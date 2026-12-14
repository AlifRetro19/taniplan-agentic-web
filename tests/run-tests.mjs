#!/usr/bin/env node
/* TaniPlan test suite: validator, math, sly_data, budgets, peer loading
 * over two loopback origins, write confirmation, MCP client vs a local
 * mock MCP server, and BYOK failure modes. Zero dependencies. */
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  ActionRegistry, Budget, ConsentManager, Trace,
  validateManifest, validateNetwork, filterSlyData, rainWindowCalc,
  loadPeerNetwork, runLocalPlan, mcpListTools, mcpCallTool, runByokChat,
} from "../site/runtime/runtime.js";
import { registerSiteActions } from "../site/runtime/site-actions.js";
import { validateBundle } from "../validator/validate.mjs";
import { serveStatic } from "./static-server.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
let passed = 0, failed = 0;
function check(name, cond, extra = "") {
  if (cond) { passed++; console.log(`PASS  ${name}`); }
  else { failed++; console.log(`FAIL  ${name} ${extra}`); }
}

const cropsData = JSON.parse(await readFile(join(root, "site/data/crops.json"), "utf8"));
const manifest = JSON.parse(await readFile(join(root, "site/agent-manifest.json"), "utf8"));
const network = JSON.parse(await readFile(join(root, "site/taniplan.network.json"), "utf8"));
const links = JSON.parse(await readFile(join(root, "site/links.json"), "utf8"));

/* 1. Bundle validation */
for (const dir of ["site", "peer"]) {
  const checks = await validateBundle(join(root, dir));
  check(`validator: ${dir} bundle passes`, checks.every((c) => c.ok), JSON.stringify(checks.filter((c) => !c.ok)));
}
check("manifest validation clean", validateManifest(manifest).length === 0);
check("network validation clean", validateNetwork(network, manifest.networks[0]).errors.length === 0);

/* 2. Invalid networks are rejected (spec 6.7) */
const dup = structuredClone(network);
dup.tools.push(structuredClone(dup.tools[0]));
check("duplicate agent name rejected", validateNetwork(dup, manifest.networks[0]).errors.some((e) => e.includes("duplicate")));
const badFront = structuredClone(manifest.networks[0]);
badFront.front_man = "nope";
check("invalid front agent rejected", validateNetwork(network, badFront).errors.length > 0);
const evil = structuredClone(network);
evil.tools[0].code = "alert(1)";
check("executable definition rejected", validateNetwork(evil, manifest.networks[0]).errors.some((e) => e.includes("executable")));

/* 3. sly_data deny-by-default */
const filtered = filterSlyData({ farm_name: "X", budget_cap_idr: 5, crop_name: "maize", rain_series: [1] }, ["crop_name", "rain_series"]);
check("sly filter passes only allow-listed fields", filtered.passed.crop_name === "maize" && filtered.withheld.includes("budget_cap_idr") && filtered.withheld.includes("farm_name"));

/* 4. Deterministic math */
const trace = new Trace();
const consent = new ConsentManager(async () => ({ approved: true, remember: true }));
const budget = new Budget(manifest.limits);
const registry = new ActionRegistry({ consent, confirmWrite: async () => true, trace, budget });
const memoryStore = new Map();
registerSiteActions(registry, {
  cropsData,
  storage: { getItem: (k) => memoryStore.get(k) ?? null, setItem: (k, v) => memoryStore.set(k, v) },
  fetchImpl: async (url) => {
    if (String(url).includes("api.open-meteo.com")) {
      return { ok: true, json: async () => ({ timezone: "Asia/Jakarta", daily: { time: ["2026-12-15"], precipitation_sum: [12, 8, 0, 22, 4, 0, 0, 15, 30, 2, 0, 0, 6, 9, 0, 0], temperature_2m_max: [31], temperature_2m_min: [24], et0_fao_evapotranspiration: [4] } }) };
    }
    return fetch(url);
  },
});
const calc = await registry.dispatch("calc_inputs", { cropId: "maize", areaM2: 10000, plantingDate: "2026-12-21", forecastRainMm: 50, forecastDays: 14 });
check("calc_inputs: 1 ha maize plants = 71429", calc.result.plants === 71429, JSON.stringify(calc.result.plants));
check("calc_inputs: seed 22 kg (20 x 1.1 buffer)", calc.result.seedKg === 22, String(calc.result.seedKg));
check("calc_inputs: urea = 150/0.46", calc.result.fertilizerProducts.ureaKg === 326.09, String(calc.result.fertilizerProducts.ureaKg));
check("calc_inputs: irrigation = (70-50)mm x 10000m2", calc.result.water.irrigationLitres === 200000, String(calc.result.water.irrigationLitres));
const badArgs = await registry.dispatch("calc_inputs", { cropId: "maize", areaM2: -5, plantingDate: "2026-12-21" });
check("schema validation rejects negative area", badArgs.status === "error");

const rain = rainWindowCalc({ dailyRainMm: [12, 8, 0, 22, 4, 0, 0, 15, 30, 2, 0, 0, 6, 9, 0, 0], waterNeedMmPerWeek: 35, floodThresholdMmPerDay: 40 });
check("rain_window_calc returns a verdict", ["good", "dry", "wet"].includes(rain.verdict), JSON.stringify(rain));
const flood = rainWindowCalc({ dailyRainMm: [90, 90, 90, 90, 90], waterNeedMmPerWeek: 35, floodThresholdMmPerDay: 40 });
check("rain_window_calc flags flood days as wet", flood.verdict === "wet" && flood.floodDays === 5);

/* 5. Write confirmation gate */
const denyRegistry = new ActionRegistry({ consent, confirmWrite: async () => false, trace, budget: new Budget() });
registerSiteActions(denyRegistry, { cropsData, storage: { getItem: () => null, setItem: () => {} } });
const denied = await denyRegistry.dispatch("save_plan", { plan: { crop: "Maize" } });
check("write declined by visitor = cancelled, nothing saved", denied.status === "cancelled");
const saved = await registry.dispatch("save_plan", { plan: { crop: "Maize" }, label: "test" });
check("write confirmed = saved with receipt id", saved.status === "succeeded" && saved.result.id.startsWith("plan-"));

/* 6. Budgets stop over-budget runs */
const tiny = new Budget({ max_steps: 1, max_agent_invocations: 1, max_remote_calls: 0, max_depth: 1, max_elapsed_ms: 60000 });
tiny.step();
let budgetThrew = false;
try { tiny.step(); } catch { budgetThrew = true; }
check("step budget throws over_budget", budgetThrew);

/* 7. Peer loading over two loopback origins + full local plan */
const siteServer = await serveStatic(join(root, "site"), 18180);
const peerServer = await serveStatic(join(root, "peer"), 18181);
try {
  const peer = await loadPeerNetwork("http://127.0.0.1:18181/cuaca_desk", {
    consent, trace, budget: new Budget(), allowedPeers: ["http://127.0.0.1:18181"],
  });
  check("peer network loads with exact name match", peer.name === "cuaca_desk" && peer.entry.front_man === "cuaca_front");

  let wrongNameThrew = false;
  try {
    await loadPeerNetwork("http://127.0.0.1:18181/not_a_network", { consent, trace, budget: new Budget(), allowedPeers: ["http://127.0.0.1:18181"] });
  } catch (e) { wrongNameThrew = e.code === "peer_network_not_found"; }
  check("peer exact-name mismatch fails closed", wrongNameThrew);

  let deniedOriginThrew = false;
  try {
    await loadPeerNetwork("https://evil.example/cuaca_desk", { consent, trace, budget: new Budget(), allowedPeers: ["https://cuacadesk.pages.dev"] });
  } catch (e) { deniedOriginThrew = e.code === "denied_origin"; }
  check("denied origin refused before contact", deniedOriginThrew);

  const declineConsent = new ConsentManager(async () => ({ approved: false }));
  let declineThrew = false;
  try {
    await loadPeerNetwork("http://127.0.0.1:18181/cuaca_desk", { consent: declineConsent, trace, budget: new Budget(), allowedPeers: ["http://127.0.0.1:18181"] });
  } catch (e) { declineThrew = e.code === "consent_declined"; }
  check("declined consent stops peer load", declineThrew);

  const planTrace = new Trace();
  const planConsent = new ConsentManager(async () => ({ approved: true, remember: true }));
  const planBudget = new Budget(manifest.limits);
  const planRegistry = new ActionRegistry({ consent: planConsent, confirmWrite: async () => true, trace: planTrace, budget: planBudget });
  registerSiteActions(planRegistry, {
    cropsData,
    storage: { getItem: (k) => memoryStore.get(k) ?? null, setItem: (k, v) => memoryStore.set(k, v) },
    fetchImpl: async (url) => {
      if (String(url).includes("api.open-meteo.com")) {
        return { ok: true, json: async () => ({ timezone: "Asia/Jakarta", daily: { time: ["2026-12-15"], precipitation_sum: [12, 8, 0, 22, 4, 0, 0, 15, 30, 2, 0, 0, 6, 9, 0, 0], temperature_2m_max: [31], temperature_2m_min: [24], et0_fao_evapotranspiration: [4] } }) };
      }
      return fetch(url);
    },
  });
  const result = await runLocalPlan({
    input: { cropId: "chili", regionLabel: "Bogor, West Java", lat: -6.6, lon: 106.8, areaM2: 500, plantingDate: "2026-12-21", farmName: "Kebun Bre", budgetCapIdr: 3000000 },
    registry: planRegistry, network, links: { networks: { taniplan: { cuaca_desk: "http://127.0.0.1:18181/cuaca_desk" } } },
    consent: planConsent, trace: planTrace, budget: planBudget, allowedPeers: ["http://127.0.0.1:18181"],
  });
  check("full local plan succeeds", result.status === "succeeded", result.error || "");
  check("plan includes peer verdict", Boolean(result.plan?.peerVerdict?.verdict), JSON.stringify(result.plan?.peerVerdict));
  check("private fields withheld from peer", result.slyWithheld.includes("budget_cap_idr") && result.slyWithheld.includes("farm_name"), JSON.stringify(result.slyWithheld));
  check("plan budget status computed locally", ["within", "over"].includes(result.plan?.budget?.budget_status));
  check("receipt chain verifies", await planTrace.verifyChain());
  check("trace never contains the budget cap value", !JSON.stringify(planTrace.events).includes("3000000"));
} finally {
  siteServer.close();
  peerServer.close();
}

/* 8. MCP client against a local mock MCP server */
const mcpServer = createServer(async (req, res) => {
  let body = "";
  for await (const chunk of req) body += chunk;
  const rpc = JSON.parse(body);
  const result = rpc.method === "initialize"
    ? { protocolVersion: "2025-06-18", capabilities: {}, serverInfo: { name: "mock", version: "1" } }
    : rpc.method === "tools/list"
      ? { tools: [{ name: "echo", description: "Echo", inputSchema: { type: "object" } }] }
      : { content: [{ type: "text", text: `echo:${rpc.params.arguments.text}` }] };
  res.writeHead(200, { "content-type": "application/json" });
  res.end(JSON.stringify({ jsonrpc: "2.0", id: rpc.id, result }));
});
await new Promise((r) => mcpServer.listen(18182, "127.0.0.1", r));
try {
  const mcpConsent = new ConsentManager(async () => ({ approved: true, remember: true }));
  const tools = await mcpListTools("http://127.0.0.1:18182/mcp", { consent: mcpConsent, trace, budget: new Budget() });
  check("MCP tools/list works", tools.tools[0].name === "echo");
  const called = await mcpCallTool("http://127.0.0.1:18182/mcp", "echo", { text: "halo" }, { consent: mcpConsent, trace, budget: new Budget() });
  check("MCP tools/call works", called.content[0].text === "echo:halo");
} finally {
  mcpServer.close();
}

/* 9. BYOK failure modes */
let setupThrew = false;
try {
  await runByokChat({ network, registry, router: "https://api.otari.ai/api/v1", model: "x", apiKey: "", messages: [], dispatchAgentTool: async () => ({}), trace, budget: new Budget() });
} catch (e) { setupThrew = e.code === "setup_error"; }
check("BYOK without key stops with setup error", setupThrew);

/* BYOK happy path vs a mock OpenAI-compatible router with streaming */
const routerServer = createServer(async (req, res) => {
  let body = "";
  for await (const chunk of req) body += chunk;
  const payload = JSON.parse(body);
  const hasToolResult = payload.messages.some((m) => m.role === "tool");
  res.writeHead(200, { "content-type": "text/event-stream" });
  if (!hasToolResult) {
    res.end(`data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: "c1", function: { name: "website_lookup_crop", arguments: "{\"cropId\":\"maize\"}" } }] } }] })}\n\ndata: [DONE]\n\n`);
  } else {
    res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: "Maize needs 20 kg seed per hectare before buffer." } }] })}\n\ndata: [DONE]\n\n`);
  }
});
await new Promise((r) => routerServer.listen(18183, "127.0.0.1", r));
try {
  const { content } = await runByokChat({
    network, registry, router: "http://127.0.0.1:18183/v1", model: "mock", apiKey: "test-key",
    messages: [{ role: "user", content: "Seed for maize?" }],
    dispatchAgentTool: async (name, args) => registry.dispatch(name.replace("website_", ""), args),
    trace, budget: new Budget(),
  });
  check("BYOK streaming tool loop completes", content.includes("20 kg"), content);
} finally {
  routerServer.close();
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
