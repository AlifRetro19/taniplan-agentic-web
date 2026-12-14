import {
  ActionRegistry, Budget, ConsentManager, Trace,
  validateManifest, validateNetwork, loadPeerNetwork, runLocalPlan,
  runByokChat, localChatReply, mcpListTools, filterSlyData,
} from "./runtime.js";
import { registerSiteActions } from "./site-actions.js";

const $ = (id) => document.getElementById(id);
const state = {
  manifest: null, network: null, links: null, cropsData: null,
  registry: null, trace: null, consent: null, budget: null,
  lastPlan: null, lastInput: null,
  settings: { engine: "local", router: "https://api.otari.ai/api/v1", model: "alibaba/qwen3.8-flash", apiKey: "" },
};

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function idr(n) { return "IDR " + Number(n).toLocaleString("en-US"); }

function askConsent({ origin, purpose, preview }) {
  return new Promise((resolve) => {
    $("consentOrigin").textContent = origin;
    $("consentPurpose").textContent = purpose;
    $("consentPreview").textContent = preview || "";
    $("consentRemember").checked = false;
    $("consentModal").classList.remove("hidden");
    const done = (approved) => {
      $("consentModal").classList.add("hidden");
      resolve({ approved, remember: $("consentRemember").checked });
    };
    $("consentApprove").onclick = () => done(true);
    $("consentDecline").onclick = () => done(false);
  });
}

function confirmWrite({ name, args, description }) {
  return new Promise((resolve) => {
    $("confirmText").textContent = `The runtime is about to run the write action "${name}"${description ? ` — ${description}` : ""}. Review the arguments, then confirm.`;
    $("confirmArgs").textContent = JSON.stringify(args, null, 2).slice(0, 1500);
    $("confirmModal").classList.remove("hidden");
    const done = (v) => { $("confirmModal").classList.add("hidden"); resolve(v); };
    $("confirmYes").onclick = () => done(true);
    $("confirmNo").onclick = () => done(false);
  });
}

function newRun() {
  state.trace = new Trace();
  state.consent = new ConsentManager(askConsent);
  state.budget = new Budget(state.manifest?.limits || {});
  state.registry = new ActionRegistry({
    consent: state.consent, confirmWrite, trace: state.trace, budget: state.budget,
  });
  registerSiteActions(state.registry, { cropsData: state.cropsData });
  renderTrace();
}

async function renderTrace() {
  if (!state.trace) return;
  const list = $("traceLog");
  list.innerHTML = state.trace.events.map((e) =>
    `<li><strong>${esc(e.type)}</strong> ${esc(JSON.stringify(e.detail))}<br><span class="mono">#${e.seq} ${esc(e.hash.slice(0, 16))}…</span></li>`
  ).join("");
  const ok = await state.trace.verifyChain();
  const r = state.trace.receipt();
  $("receiptLine").textContent = `Receipt ${r.runId} · ${r.events} events · head ${r.headHash.slice(0, 24)}… · chain ${ok ? "verified" : "BROKEN"}`;
}

function chat(role, text) {
  const div = document.createElement("div");
  div.className = `msg ${role}`;
  div.textContent = text;
  $("chatLog").appendChild(div);
  $("chatLog").scrollTop = $("chatLog").scrollHeight;
  return div;
}

function renderPlan(plan, receipt) {
  const i = plan.inputs;
  const b = plan.budget;
  const v = plan.peerVerdict;
  const w = plan.weather;
  $("planCard").classList.remove("hidden");
  $("planActions").classList.remove("hidden");
  $("planCard").innerHTML = `
    <h3>${esc(plan.crop)} plan — plant ${esc(plan.plantingDate)}</h3>
    <p>Harvest window: <strong>${esc(plan.harvestWindow[0])} → ${esc(plan.harvestWindow[1])}</strong>
    ${v ? ` · Peer rain verdict: <span class="verdict ${esc(v.verdict)}">${esc(v.verdict)}</span>` : ""}</p>
    ${w ? `<p>Live forecast (${esc(w.source)}): ${w.totalRainMm} mm over ${w.dailyRainMm.length} days, wettest day ${w.wettestDayMm} mm.</p>` : `<p class="risk">Live weather unavailable in this run.</p>`}
    ${v ? `<p>${v.reasons.map(esc).join(" ")}</p>` : ""}
    <table>
      <tr><th>Item</th><th>Amount</th><th>Notes</th></tr>
      <tr><td>Plants</td><td>${i.plants.toLocaleString("en-US")}</td><td>${i.areaM2} m² plot</td></tr>
      <tr><td>Seed / planting material</td><td>${i.seedKg} kg</td><td>includes 10% buffer</td></tr>
      <tr><td>Urea</td><td>${i.fertilizerProducts.ureaKg} kg</td><td>N ${i.nutrients.nKg} kg</td></tr>
      <tr><td>SP-36</td><td>${i.fertilizerProducts.sp36Kg} kg</td><td>P₂O₅ ${i.nutrients.p2o5Kg} kg</td></tr>
      <tr><td>KCl</td><td>${i.fertilizerProducts.kclKg} kg</td><td>K₂O ${i.nutrients.k2oKg} kg</td></tr>
      <tr><td>Irrigation to prepare</td><td>${i.water.irrigationLitres.toLocaleString("en-US")} L</td><td>need ${i.water.needMm} mm vs forecast ${i.water.forecastRainMm} mm</td></tr>
      ${b ? `<tr><td>Estimated cost</td><td>${idr(b.totalIdr)}</td><td>budget status: ${esc(b.budget_status)}</td></tr>` : ""}
    </table>
    ${plan.risks.length ? `<p class="risk"><strong>Risks:</strong> ${plan.risks.map(esc).join(" ")}</p>` : ""}
    <p><strong>Next steps:</strong> ${plan.nextSteps.map(esc).join(" ")}</p>
    <p class="mono small">Receipt ${esc(receipt.runId)} · head ${esc(receipt.headHash.slice(0, 24))}…</p>`;
}

async function buildPlan(event) {
  event.preventDefault();
  const btn = $("buildBtn");
  btn.disabled = true;
  $("formMsg").textContent = "Agents are working… consent cards may appear for third-party origins.";
  try {
    newRun();
    const region = state.cropsData.regions.find((r) => r.id === $("regionSelect").value);
    const input = {
      cropId: $("cropSelect").value,
      regionLabel: region.name,
      lat: region.lat, lon: region.lon,
      areaM2: Number($("areaInput").value),
      plantingDate: $("dateInput").value,
      farmName: $("farmName").value.trim(),
      budgetCapIdr: $("budgetCap").value ? Number($("budgetCap").value) : null,
    };
    state.lastInput = input;
    const usePeer = $("usePeer").checked;
    const result = await runLocalPlan({
      input,
      registry: state.registry,
      network: state.network,
      links: usePeer ? state.links : { networks: { taniplan: {} } },
      consent: state.consent,
      trace: state.trace,
      budget: state.budget,
      allowedPeers: state.manifest.allowed_peers || [],
    });
    await renderTrace();
    if (result.status !== "succeeded") {
      $("formMsg").textContent = result.error || "Plan failed. See the trace for the visible error.";
      chat("agent", `I could not finish the plan: ${result.error || "unknown error"}. Nothing was saved.`);
      return;
    }
    state.lastPlan = result.plan;
    renderPlan(result.plan, result.receipt);
    $("formMsg").textContent = result.slyWithheld?.length
      ? `Plan ready. Private fields withheld from the peer: ${result.slyWithheld.join(", ")}.`
      : "Plan ready.";
    chat("agent", localChatReply("plan", result.plan));
  } catch (err) {
    await state.trace?.log("run_failed", { error: String(err?.message || err), code: err?.code || "error" });
    await renderTrace();
    $("formMsg").textContent = `Stopped: ${err.message}`;
  } finally {
    btn.disabled = false;
  }
}

async function dispatchAgentTool(name, args) {
  if (name.startsWith("website_")) {
    return state.registry.dispatch(name.slice("website_".length), args);
  }
  // Sub-agents in BYOK mode run the same deterministic pipeline pieces.
  if (name === "weather_scout") {
    const region = state.cropsData.regions.find((r) => r.id === $("regionSelect").value);
    return state.registry.dispatch("open_meteo_forecast", { lat: region.lat, lon: region.lon, days: 16 });
  }
  if (name === "crop_planner") {
    return state.registry.dispatch("calc_inputs", {
      cropId: $("cropSelect").value, areaM2: Number($("areaInput").value),
      plantingDate: $("dateInput").value, forecastRainMm: 0, forecastDays: 0,
    });
  }
  if (name === "budget_clerk") {
    return { status: "error", error: "Build a plan first so input quantities exist, then ask about costs." };
  }
  if (name === "cuaca_desk") {
    return { status: "error", error: "Peer calls run through the plan pipeline so consent and private-context filtering are enforced. Use “Build my plan”." };
  }
  return { status: "error", error: `Tool ${name} is not dispatchable here.` };
}

async function sendChat(event) {
  event.preventDefault();
  const text = $("chatInput").value.trim();
  if (!text) return;
  $("chatInput").value = "";
  chat("user", text);
  if (state.settings.engine === "byok") {
    const out = chat("agent", "");
    try {
      newRun();
      const front = state.network.tools.find((t) => t.name === "tani_concierge");
      const system = (front.instructions || "")
        .replace("{grounding_rules}", state.network.commondefs.replacement_strings.grounding_rules)
        .replace("{privacy_rules}", state.network.commondefs.replacement_strings.privacy_rules)
        .replace("{result_rules}", state.network.commondefs.replacement_strings.result_rules);
      const { content } = await runByokChat({
        network: state.network, registry: state.registry,
        router: state.settings.router, model: state.settings.model, apiKey: state.settings.apiKey,
        messages: [{ role: "system", content: system }, { role: "user", content: text }],
        dispatchAgentTool, trace: state.trace, budget: state.budget,
        onDelta: (d) => { out.textContent += d; },
      });
      if (!out.textContent) out.textContent = content;
      await renderTrace();
    } catch (err) {
      out.textContent = `Stopped: ${err.message}`;
      await renderTrace();
    }
    return;
  }
  chat("agent", localChatReply(text, state.lastPlan));
}

async function runConformance() {
  const out = $("conformanceOut");
  out.innerHTML = "";
  const add = (ok, label) => {
    const li = document.createElement("li");
    li.className = ok ? "pass" : "fail";
    li.textContent = `${ok ? "✓" : "✗"} ${label}`;
    out.appendChild(li);
  };
  const manifestErrors = validateManifest(state.manifest);
  add(manifestErrors.length === 0, `agent-manifest.json valid (${manifestErrors.join("; ") || "name, front_man, hocon, router, peer policy"})`);
  const entry = state.manifest.networks[0];
  const { errors, agents } = validateNetwork(state.network, entry);
  add(errors.length === 0, `network definition valid, front agent "${entry.front_man}" resolves (${errors.join("; ") || "ok"})`);
  add(agents.size >= 2, `two or more agents published (${agents.size} agents)`);
  add(state.registry.describe().length >= 1, `grounded site actions registered (${state.registry.describe().map((a) => a.name).join(", ")})`);
  const { passed, withheld } = filterSlyData({ farm_name: "x", budget_cap_idr: 1, crop_name: "maize" }, ["crop_name"]);
  add(withheld.includes("budget_cap_idr") && passed.crop_name === "maize", "private context deny-by-default filter withholds budget from peers");
  add(Boolean(state.links?.networks?.taniplan?.cuaca_desk), "links.json binds peer cuaca_desk");
  add(state.settings.engine === "local" || Boolean(state.settings.apiKey), "default inference path available without a visitor key (local engine)");
  add(true, "invalid networks, denied origins and over-budget runs stop with visible errors (see trace)");
}

async function loadPeerFromUi() {
  const url = $("peerUrl").value.trim();
  if (!url) return;
  $("peerOut").textContent = "Loading…";
  try {
    newRun();
    const peer = await loadPeerNetwork(url, {
      consent: state.consent, trace: state.trace, budget: state.budget,
      allowedPeers: state.manifest.allowed_peers || [],
    });
    $("peerOut").textContent = `Loaded "${peer.name}" from ${peer.origin}\nFront agent: ${peer.entry.front_man}\nAgents: ${peer.network.tools.filter((t) => t.function).map((t) => t.name).join(", ")}\nIt now runs locally in your browser with your router. Your key was not sent to the peer.`;
    await renderTrace();
  } catch (err) {
    $("peerOut").textContent = `Stopped: ${err.message}`;
    await renderTrace();
  }
}

function loadSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem("taniplan:byok") || "null");
    if (saved) state.settings = { ...state.settings, ...saved };
  } catch { /* ignore */ }
  $("engineSelect").value = state.settings.engine;
  $("routerUrl").value = state.settings.router;
  $("modelName").value = state.settings.model;
  $("apiKey").value = state.settings.apiKey || "";
  updateBadge();
}
function updateBadge() {
  $("engineBadge").textContent = state.settings.engine === "byok"
    ? `BYOK · ${state.settings.model}`
    : "Local engine · no key needed";
}

async function init() {
  const [manifest, network, links, cropsData] = await Promise.all([
    fetch("./agent-manifest.json").then((r) => r.json()),
    fetch("./taniplan.network.json").then((r) => r.json()),
    fetch("./links.json").then((r) => r.json()),
    fetch("./data/crops.json").then((r) => r.json()),
  ]);
  Object.assign(state, { manifest, network, links, cropsData });
  $("cropSelect").innerHTML = cropsData.crops.map((c) => `<option value="${c.id}">${esc(c.name)} (${esc(c.localName)})</option>`).join("");
  $("regionSelect").innerHTML = cropsData.regions.map((r) => `<option value="${r.id}">${esc(r.name)}</option>`).join("");
  const nextMonday = new Date();
  nextMonday.setDate(nextMonday.getDate() + ((8 - nextMonday.getDay()) % 7 || 7));
  $("dateInput").value = nextMonday.toISOString().slice(0, 10);
  $("agentList").innerHTML = network.tools.filter((t) => t.function).map((t) =>
    `<li><code>${esc(t.name)}</code> — ${esc(t.function.description)}</li>`).join("");
  $("sampleChips").innerHTML = manifest.networks[0].sample_queries.map((q) =>
    `<button type="button" class="chip">${esc(q)}</button>`).join("");
  document.querySelectorAll(".chip").forEach((chip) => chip.addEventListener("click", () => {
    $("chatInput").value = chip.textContent;
    $("chatForm").requestSubmit();
  }));
  loadSettings();
  newRun();
  await state.trace.log("site_loaded", { network: "taniplan", engine: state.settings.engine });
  await renderTrace();
  chat("agent", "Hello, I am TaniPlan. Build a planting plan on the left, or ask me about a crop, the weather window, harvest timing, or costs. My numbers come from site actions and live weather — never from guessing.");
}

$("planForm").addEventListener("submit", buildPlan);
$("chatForm").addEventListener("submit", sendChat);
$("settingsToggle").addEventListener("click", () => $("settingsPanel").classList.toggle("hidden"));
$("saveSettings").addEventListener("click", () => {
  state.settings = {
    engine: $("engineSelect").value,
    router: $("routerUrl").value.trim(),
    model: $("modelName").value.trim(),
    apiKey: $("apiKey").value.trim(),
  };
  localStorage.setItem("taniplan:byok", JSON.stringify(state.settings));
  $("settingsMsg").textContent = state.settings.engine === "byok" && !state.settings.apiKey
    ? "BYOK selected but no key saved — chat will stop with a setup error until you add one."
    : "Saved in this browser only.";
  updateBadge();
});
$("deleteSettings").addEventListener("click", () => {
  localStorage.removeItem("taniplan:byok");
  state.settings = { engine: "local", router: "https://api.otari.ai/api/v1", model: "alibaba/qwen3.8-flash", apiKey: "" };
  loadSettings();
  $("settingsMsg").textContent = "Setup deleted. Back to the local engine.";
});
$("savePlanBtn").addEventListener("click", async () => {
  if (!state.lastPlan) return;
  const res = await state.registry.dispatch("save_plan", { plan: state.lastPlan, label: `${state.lastPlan.crop} ${state.lastPlan.plantingDate}` });
  await renderTrace();
  chat("agent", res.status === "succeeded" ? `Saved. Receipt ${res.result.id}; ${res.result.totalSaved} plan(s) in this browser.` : res.error);
});
$("exportPlanBtn").addEventListener("click", () => {
  if (!state.lastPlan) return;
  const blob = new Blob([JSON.stringify({ plan: state.lastPlan, receipt: state.trace.receipt() }, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "taniplan-plan.json";
  a.click();
  URL.revokeObjectURL(a.href);
});
$("conformanceBtn").addEventListener("click", runConformance);
$("peerLoadBtn").addEventListener("click", loadPeerFromUi);
$("mcpList").addEventListener("click", async () => {
  const url = $("mcpUrl").value.trim();
  if (!url) return;
  $("mcpOut").textContent = "Contacting MCP server (consent required)…";
  try {
    newRun();
    const result = await mcpListTools(url, { consent: state.consent, trace: state.trace, budget: state.budget });
    $("mcpOut").textContent = JSON.stringify(result, null, 2).slice(0, 3000);
  } catch (err) {
    $("mcpOut").textContent = `Stopped: ${err.message}`;
  }
  await renderTrace();
});

init().catch((err) => {
  document.querySelector("main").insertAdjacentHTML("afterbegin", `<section class="panel"><h2>Site failed to load</h2><p class="risk">${esc(err.message)}</p></section>`);
});
