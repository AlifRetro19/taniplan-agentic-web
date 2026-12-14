/*
 * TaniPlan runtime — an original, dependency-free implementation of the
 * Open Agentic Web MVP Profile 0.3 minimum behaviours:
 *  - manifest + network parsing and validation (spec 3.1, 3.3)
 *  - agent loop with bounded execution (spec 3.1)
 *  - registered local site actions with schema validation and write
 *    confirmation (spec 3.1, 5)
 *  - peer network loading from a second origin after consent (spec 3.2)
 *  - pluggable inference: local deterministic engine by default, optional
 *    BYOK OpenAI-compatible router (spec 4)
 *  - deny-by-default private context (sly_data) filtering (spec 2.1, 5)
 *  - MCP client over HTTP JSON-RPC with consent (spec 3.1)
 *  - observable execution trace + SHA-256 hash-chained receipts (spec 5)
 *
 * Written for the Open Agentic Web Challenge. MIT licensed.
 */

export class RuntimeError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

/* ------------------------------------------------------------------ */
/* Small utilities                                                     */
/* ------------------------------------------------------------------ */

export function isPlainObject(v) {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export async function sha256Hex(text) {
  const subtle = globalThis.crypto?.subtle;
  if (subtle) {
    const buf = await subtle.digest("SHA-256", new TextEncoder().encode(text));
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
  }
  // FNV-1a fallback for non-secure contexts (labelled, never silent).
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return "fnv1a-" + h.toString(16).padStart(8, "0");
}

export function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

/* ------------------------------------------------------------------ */
/* Minimal JSON Schema validation (subset used by our schemas)         */
/* ------------------------------------------------------------------ */

export function validateAgainstSchema(value, schema, path = "$") {
  const errors = [];
  if (!isPlainObject(schema)) return errors;
  const type = schema.type;
  if (type === "object") {
    if (!isPlainObject(value)) {
      errors.push(`${path}: expected object`);
      return errors;
    }
    for (const key of schema.required || []) {
      if (!(key in value)) errors.push(`${path}.${key}: required`);
    }
    for (const [key, propSchema] of Object.entries(schema.properties || {})) {
      if (key in value) errors.push(...validateAgainstSchema(value[key], propSchema, `${path}.${key}`));
    }
  } else if (type === "array") {
    if (!Array.isArray(value)) errors.push(`${path}: expected array`);
    else if (schema.items) value.forEach((item, i) => errors.push(...validateAgainstSchema(item, schema.items, `${path}[${i}]`)));
  } else if (type === "string") {
    if (typeof value !== "string") errors.push(`${path}: expected string`);
  } else if (type === "number" || type === "integer") {
    if (typeof value !== "number" || Number.isNaN(value)) errors.push(`${path}: expected number`);
    else {
      if (type === "integer" && !Number.isInteger(value)) errors.push(`${path}: expected integer`);
      if (schema.minimum !== undefined && value < schema.minimum) errors.push(`${path}: below minimum ${schema.minimum}`);
      if (schema.maximum !== undefined && value > schema.maximum) errors.push(`${path}: above maximum ${schema.maximum}`);
    }
  } else if (type === "boolean") {
    if (typeof value !== "boolean") errors.push(`${path}: expected boolean`);
  }
  if (schema.enum && !schema.enum.includes(value)) {
    errors.push(`${path}: must be one of ${schema.enum.join(", ")}`);
  }
  return errors;
}

/* ------------------------------------------------------------------ */
/* Network + manifest validation (spec 3.1: reject before model call)  */
/* ------------------------------------------------------------------ */

const EXECUTABLE_KEYS = ["code", "script", "handler", "eval", "module_url"];

export function validateNetwork(network, manifestEntry) {
  const errors = [];
  if (!isPlainObject(network)) return ["network: expected a JSON object"];
  if (!isPlainObject(network.metadata) || !network.metadata.description) {
    errors.push("metadata.description: required");
  }
  const tools = network.tools;
  if (!Array.isArray(tools) || tools.length === 0) {
    errors.push("tools: required non-empty array");
    return errors;
  }
  const names = new Set();
  const agents = new Map();
  for (const tool of tools) {
    if (!isPlainObject(tool) || typeof tool.name !== "string" || !tool.name) {
      errors.push("tools[]: every entry needs a name");
      continue;
    }
    if (names.has(tool.name)) errors.push(`tools: duplicate name "${tool.name}"`);
    names.add(tool.name);
    for (const key of EXECUTABLE_KEYS) {
      if (key in tool) errors.push(`tools.${tool.name}: unsupported executable definition "${key}"`);
    }
    if (tool.function || tool.instructions) {
      agents.set(tool.name, tool);
      if (!tool.function?.description) errors.push(`tools.${tool.name}.function.description: required`);
      const params = tool.function?.parameters;
      if (params !== undefined) {
        if (!isPlainObject(params) || params.type !== "object") {
          errors.push(`tools.${tool.name}.function.parameters: must be a JSON Schema object`);
        }
      }
      if (tool.instructions !== undefined && typeof tool.instructions !== "string") {
        errors.push(`tools.${tool.name}.instructions: must be a string`);
      }
    } else if (typeof tool.toolbox !== "string") {
      errors.push(`tools.${tool.name}: an entry must be an agent (function/instructions) or a toolbox tool`);
    }
  }
  // References must resolve: internal names, peer symbolic names resolved via
  // links.json, or absolute peer URLs are all acceptable at load time.
  const symbolic = new Set();
  for (const agent of agents.values()) {
    for (const ref of agent.tools || []) {
      if (typeof ref !== "string") {
        errors.push(`tools.${agent.name}.tools: references must be strings in this profile`);
        continue;
      }
      if (/^https?:\/\//.test(ref)) continue; // direct peer URL
      if (!names.has(ref)) symbolic.add(ref); // may resolve via links.json
    }
    const allow = agent.allow || {};
    for (const dir of ["to_downstream", "from_downstream", "to_upstream"]) {
      const list = allow[dir]?.sly_data;
      if (list !== undefined && (!Array.isArray(list) || list.some((x) => typeof x !== "string"))) {
        errors.push(`tools.${agent.name}.allow.${dir}.sly_data: must be an array of field names`);
      }
    }
  }
  if (manifestEntry) {
    const front = manifestEntry.front_man;
    if (!front || !agents.has(front)) errors.push(`front_man "${front}": not an agent in this network`);
    if (manifestEntry.name && network.metadata?.name && network.metadata.name !== manifestEntry.name) {
      errors.push("network name does not match manifest entry name");
    }
  }
  return { errors, agents, symbolicRefs: [...symbolic] };
}

export function validateManifest(manifest) {
  const errors = [];
  if (!isPlainObject(manifest)) return ["manifest: expected a JSON object"];
  if (!Array.isArray(manifest.networks) || manifest.networks.length === 0) {
    errors.push("networks: required non-empty array");
    return errors;
  }
  const seen = new Set();
  for (const entry of manifest.networks) {
    if (!entry?.name) errors.push("networks[]: name required");
    else if (seen.has(entry.name)) errors.push(`networks: duplicate name "${entry.name}"`);
    else seen.add(entry.name);
    if (!entry?.front_man) errors.push(`networks.${entry?.name}.front_man: required`);
    if (!entry?.hocon) errors.push(`networks.${entry?.name}.hocon: required`);
  }
  if (!manifest.llm_router) errors.push("llm_router: top-site router metadata required by spec 3.3");
  if (!manifest.peer_policy) errors.push("peer_policy: required by spec 3.3");
  return errors;
}

/* ------------------------------------------------------------------ */
/* Private context (sly_data): deny by default (spec 2.1, 5)           */
/* ------------------------------------------------------------------ */

export function filterSlyData(sly, allowList) {
  const allowed = new Set(allowList || []);
  const passed = {};
  const withheld = [];
  for (const [key, value] of Object.entries(sly || {})) {
    if (allowed.has(key)) passed[key] = value;
    else withheld.push(key);
  }
  return { passed, withheld };
}

/* ------------------------------------------------------------------ */
/* Execution budgets (spec 3.1: finite limits)                         */
/* ------------------------------------------------------------------ */

export class Budget {
  constructor(limits = {}) {
    this.maxSteps = limits.max_steps ?? 12;
    this.maxInvocations = limits.max_agent_invocations ?? 20;
    this.maxRemoteCalls = limits.max_remote_calls ?? 6;
    this.maxDepth = limits.max_depth ?? 3;
    this.deadline = Date.now() + (limits.max_elapsed_ms ?? 60000);
    this.steps = 0;
    this.invocations = 0;
    this.remoteCalls = 0;
    this.stack = [];
  }
  step() {
    this.steps++;
    if (this.steps > this.maxSteps) throw new RuntimeError("over_budget", `Step budget exceeded (${this.maxSteps})`);
    this.checkTime();
  }
  invokeAgent(name) {
    this.invocations++;
    if (this.invocations > this.maxInvocations) throw new RuntimeError("over_budget", `Agent invocation budget exceeded (${this.maxInvocations})`);
    if (this.stack.length >= this.maxDepth) throw new RuntimeError("over_budget", `Composition depth exceeded (${this.maxDepth}) at ${name}`);
    this.checkTime();
    this.stack.push(name);
  }
  leaveAgent() {
    this.stack.pop();
  }
  remoteCall(origin) {
    this.remoteCalls++;
    if (this.remoteCalls > this.maxRemoteCalls) throw new RuntimeError("over_budget", `Remote call budget exceeded (${this.maxRemoteCalls}) at ${origin}`);
    this.checkTime();
  }
  checkTime() {
    if (Date.now() > this.deadline) throw new RuntimeError("over_budget", "Execution time budget exceeded");
  }
}

/* ------------------------------------------------------------------ */
/* Trace + hash-chained receipts (spec 5: observable execution)        */
/* ------------------------------------------------------------------ */

export class Trace {
  constructor() {
    this.events = [];
    this.lastHash = "0".repeat(64);
    this.runId = "run-" + Math.random().toString(36).slice(2, 10);
  }
  async log(type, detail) {
    const event = { seq: this.events.length + 1, at: new Date().toISOString(), type, detail };
    const hash = await sha256Hex(this.lastHash + JSON.stringify(event));
    event.hash = hash;
    event.prev = this.lastHash;
    this.lastHash = hash;
    this.events.push(event);
    return event;
  }
  async verifyChain() {
    let prev = "0".repeat(64);
    for (const event of this.events) {
      const { hash, prev: recordedPrev, ...rest } = event;
      if (recordedPrev !== prev) return false;
      const recomputed = await sha256Hex(prev + JSON.stringify(rest));
      if (recomputed !== hash) return false;
      prev = hash;
    }
    return true;
  }
  receipt() {
    return { runId: this.runId, events: this.events.length, headHash: this.lastHash };
  }
}

/* ------------------------------------------------------------------ */
/* Consent (spec 3.2, 5): identify origin + purpose before contact     */
/* ------------------------------------------------------------------ */

export class ConsentManager {
  constructor(askFn) {
    this.askFn = askFn; // async ({origin, purpose, preview}) => {approved, remember}
    this.remembered = new Set();
    this.decisions = [];
  }
  async request({ origin, purpose, preview }) {
    if (this.remembered.has(origin)) {
      this.decisions.push({ origin, purpose, approved: true, remembered: true });
      return true;
    }
    if (!this.askFn) throw new RuntimeError("consent_unavailable", `No consent mechanism available for ${origin}`);
    const answer = await this.askFn({ origin, purpose, preview });
    const approved = Boolean(answer?.approved);
    if (approved && answer?.remember) this.remembered.add(origin);
    this.decisions.push({ origin, purpose, approved, remembered: false });
    return approved;
  }
}

/* ------------------------------------------------------------------ */
/* Site action registry (spec 3.1)                                     */
/* ------------------------------------------------------------------ */

export class ActionRegistry {
  constructor({ consent, confirmWrite, trace, budget }) {
    this.actions = new Map();
    this.consent = consent;
    this.confirmWrite = confirmWrite; // async ({name, args, effect}) => boolean
    this.trace = trace;
    this.budget = budget;
  }
  register(name, def) {
    if (!def?.handler) throw new RuntimeError("invalid_action", `Action ${name} needs a handler`);
    this.actions.set(name, { name, effect: "read", ...def });
  }
  has(name) {
    return this.actions.has(name);
  }
  describe() {
    return [...this.actions.values()].map((a) => ({
      name: a.name,
      description: a.description || "",
      effect: a.effect,
      origin: a.origin || "same-origin",
      parameters: a.schema || { type: "object", properties: {} },
    }));
  }
  async dispatch(name, args = {}) {
    const action = this.actions.get(name);
    if (!action) {
      return { status: "error", error: `Unknown site action "${name}". Nothing ran.` };
    }
    const schemaErrors = validateAgainstSchema(args, action.schema || { type: "object" });
    if (schemaErrors.length) {
      await this.trace?.log("action_rejected", { name, errors: schemaErrors });
      return { status: "error", error: `Invalid arguments for ${name}: ${schemaErrors.join("; ")}. Nothing ran.` };
    }
    if (action.origin && action.origin !== "same-origin") {
      const approved = await this.consent.request({
        origin: action.origin,
        purpose: action.purpose || `Run site action ${name}`,
        preview: JSON.stringify(args).slice(0, 300),
      });
      await this.trace?.log("consent", { origin: action.origin, action: name, approved });
      if (!approved) return { status: "cancelled", error: `Visitor declined contact with ${action.origin}. Nothing ran.` };
      this.budget?.remoteCall(action.origin);
    }
    if (action.effect === "write") {
      if (!this.confirmWrite) return { status: "error", error: "No write-confirmation mechanism available. Nothing ran." };
      const confirmed = await this.confirmWrite({ name, args, effect: action.effect, description: action.description });
      await this.trace?.log("write_confirmation", { name, confirmed });
      if (!confirmed) return { status: "cancelled", error: "Visitor declined the write. Nothing changed." };
    }
    try {
      const result = await action.handler(args);
      await this.trace?.log("action_result", { name, status: "succeeded" });
      return { status: "succeeded", result };
    } catch (err) {
      const unknown = action.effect === "write" && err?.outcomeUnknown;
      await this.trace?.log("action_result", { name, status: unknown ? "unknown" : "error", error: String(err?.message || err) });
      return unknown
        ? { status: "unknown", error: `${name} may or may not have completed (${err.message}). Check the page; the runtime will not retry it.` }
        : { status: "error", error: `${name} failed: ${err?.message || err}. Nothing ran.` };
    }
  }
}

/* ------------------------------------------------------------------ */
/* Peer loading (spec 3.2)                                             */
/* ------------------------------------------------------------------ */

export function resolvePeerUrl(url) {
  const parsed = new URL(url);
  const parts = parsed.pathname.split("/").filter(Boolean);
  if (parts.length === 0) throw new RuntimeError("invalid_peer_url", "Peer URL must end with a network name");
  const name = parts[parts.length - 1];
  const basePath = parts.slice(0, -1).join("/");
  const base = `${parsed.origin}${basePath ? "/" + basePath : ""}`;
  return { base, name, origin: parsed.origin, manifestUrl: `${base}/agent-manifest.json` };
}

export async function loadPeerNetwork(url, { fetchImpl, consent, trace, budget, allowedPeers } = {}) {
  const fetchFn = fetchImpl || globalThis.fetch;
  const { base, name, origin, manifestUrl } = resolvePeerUrl(url);
  const isLoopback = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])/.test(origin);
  if (!origin.startsWith("https://") && !isLoopback) {
    throw new RuntimeError("insecure_peer", `Peer origin ${origin} must use HTTPS (loopback HTTP is allowed only for local development)`);
  }
  if (allowedPeers && allowedPeers.length && !allowedPeers.includes(origin) && !isLoopback) {
    await trace?.log("peer_denied", { origin, reason: "origin not in allowed_peers" });
    throw new RuntimeError("denied_origin", `Origin ${origin} is not in this site's allowed peer list. Contact refused.`);
  }
  const approved = await consent.request({
    origin,
    purpose: `Load peer agent network "${name}" and run it locally in your browser`,
    preview: `GET ${manifestUrl}`,
  });
  await trace?.log("consent", { origin, peer: name, approved });
  if (!approved) throw new RuntimeError("consent_declined", `Visitor declined contact with ${origin}. Peer not loaded.`);
  budget?.remoteCall(origin);

  const manifestRes = await fetchFn(manifestUrl, { headers: { accept: "application/json" } });
  if (!manifestRes.ok) throw new RuntimeError("peer_fetch_failed", `Peer manifest fetch failed: HTTP ${manifestRes.status}`);
  const manifest = await manifestRes.json();
  const manifestErrors = validateManifest(manifest);
  if (manifestErrors.length) throw new RuntimeError("invalid_peer_manifest", `Peer manifest invalid: ${manifestErrors.join("; ")}`);
  const entry = manifest.networks.find((n) => n.name === name);
  if (!entry) {
    throw new RuntimeError("peer_network_not_found", `Peer site does not publish a network named exactly "${name}". Refusing to substitute another network.`);
  }
  const definitionUrl = new URL(entry.hocon, `${base}/`).href;
  const defRes = await fetchFn(definitionUrl, { headers: { accept: "application/json" } });
  if (!defRes.ok) throw new RuntimeError("peer_fetch_failed", `Peer network definition fetch failed: HTTP ${defRes.status}`);
  const network = await defRes.json();
  const { errors } = validateNetwork(network, entry);
  if (errors.length) throw new RuntimeError("invalid_peer_network", `Peer network invalid: ${errors.join("; ")}`);
  await trace?.log("peer_loaded", { origin, name, front_man: entry.front_man, definitionUrl });
  return { manifest, entry, network, base, origin, name };
}

/* ------------------------------------------------------------------ */
/* Public toolbox tools available to loaded networks                   */
/* ------------------------------------------------------------------ */

export function rainWindowCalc({ dailyRainMm, waterNeedMmPerWeek, floodThresholdMmPerDay = 40 }) {
  if (!Array.isArray(dailyRainMm) || dailyRainMm.length === 0) {
    throw new RuntimeError("invalid_args", "dailyRainMm must be a non-empty array");
  }
  const need5 = (waterNeedMmPerWeek * 5) / 7;
  let best = null;
  for (let i = 0; i + 5 <= dailyRainMm.length; i++) {
    const window = dailyRainMm.slice(i, i + 5);
    const total = window.reduce((a, b) => a + b, 0);
    const floodDays = window.filter((d) => d > floodThresholdMmPerDay).length;
    const closeness = total >= need5
      ? 1 - Math.min(1, (total - need5) / Math.max(need5 * 3, 1))
      : 1 - Math.min(1, (need5 - total) / Math.max(need5, 1));
    const score = round2(closeness * 100 - floodDays * 25);
    if (!best || score > best.score) best = { startIndex: i, windowRainMm: round2(total), floodDays, score };
  }
  if (!best) best = { startIndex: 0, windowRainMm: round2(dailyRainMm.reduce((a, b) => a + b, 0)), floodDays: dailyRainMm.filter((d) => d > floodThresholdMmPerDay).length, score: 0 };
  const excess = best.windowRainMm > need5 * 2.5;
  const verdict = best.floodDays > 0 || excess ? "wet" : best.windowRainMm >= need5 * 0.6 ? "good" : "dry";
  const reasons = [];
  reasons.push(`Best 5-day window starts at forecast day ${best.startIndex + 1} with ${best.windowRainMm} mm of rain (crop need for 5 days ≈ ${round2(need5)} mm).`);
  if (best.floodDays > 0) reasons.push(`${best.floodDays} day(s) exceed the flood threshold of ${floodThresholdMmPerDay} mm/day — raised beds or delay advised.`);
  if (excess) reasons.push("Rain in the best window is more than 2.5x the crop's 5-day water need — waterlogging and nutrient leaching risk; raised beds and drainage advised.");
  if (verdict === "dry") reasons.push("Rain in the best window covers under 60% of crop water need — plan irrigation.");
  if (verdict === "good") reasons.push("Rain in the best window covers at least 60% of crop water need without flood days or excess.");
  return { ...best, verdict, reasons };
}

export const PUBLIC_TOOLS = {
  rain_window_calc: {
    description: "Score 5-day planting windows from a daily rain series against a crop water need.",
    schema: {
      type: "object",
      properties: {
        dailyRainMm: { type: "array", items: { type: "number" } },
        waterNeedMmPerWeek: { type: "number", minimum: 0 },
        floodThresholdMmPerDay: { type: "number", minimum: 0 },
      },
      required: ["dailyRainMm", "waterNeedMmPerWeek"],
    },
    handler: rainWindowCalc,
  },
};

/* ------------------------------------------------------------------ */
/* Run a loaded peer network locally (deterministic path)              */
/* ------------------------------------------------------------------ */

export async function runPeerDeterministic(peer, request, { sly, allowList, trace, budget }) {
  const { passed, withheld } = filterSlyData(sly, allowList);
  await trace?.log("sly_filter", { peer: peer.name, passed: Object.keys(passed), withheld });
  budget?.invokeAgent(peer.entry.front_man);
  try {
    budget?.step();
    const front = peer.network.tools.find((t) => t.name === peer.entry.front_man);
    // Walk the agent graph from the front agent, collecting toolbox tools
    // through sub-agents (bounded by the invocation budget).
    const toolNames = [];
    const seenAgents = new Set();
    const walk = (agentName) => {
      if (seenAgents.has(agentName)) return;
      seenAgents.add(agentName);
      const agent = peer.network.tools.find((t) => t.name === agentName);
      for (const ref of agent?.tools || []) {
        const def = peer.network.tools.find((t) => t.name === ref);
        if (def?.toolbox) toolNames.push(ref);
        else if (def?.function) walk(ref);
      }
    };
    walk(peer.entry.front_man);
    const results = {};
    for (const toolName of toolNames) {
      const toolDef = peer.network.tools.find((t) => t.name === toolName);
      const toolbox = toolDef?.toolbox || toolName;
      const impl = PUBLIC_TOOLS[toolbox];
      if (!impl) {
        await trace?.log("peer_tool_unavailable", { peer: peer.name, tool: toolName });
        results[toolName] = { status: "error", error: `Tool ${toolName} is not available in this runtime. Fail closed.` };
        continue;
      }
      const args = { ...request, ...passed };
      const errs = validateAgainstSchema(args, impl.schema);
      if (errs.length) {
        results[toolName] = { status: "error", error: errs.join("; ") };
        continue;
      }
      await trace?.log("peer_tool_call", { peer: peer.name, tool: toolName, argsKeys: Object.keys(args) });
      results[toolName] = { status: "succeeded", result: impl.handler(args) };
    }
    const primary = Object.values(results).find((r) => r.status === "succeeded");
    const output = primary ? primary.result : null;
    const returnAllow = peer.network.tools.find((t) => t.name === peer.entry.front_man)?.allow?.to_upstream?.sly_data || [];
    const slyOut = {};
    if (output?.verdict && returnAllow.includes("window_verdict")) slyOut.window_verdict = output.verdict;
    await trace?.log("peer_result", { peer: peer.name, ok: Boolean(output), slyReturned: Object.keys(slyOut) });
    return { status: output ? "succeeded" : "error", result: output, toolResults: results, slyOut, withheld };
  } finally {
    budget?.leaveAgent();
  }
}

/* ------------------------------------------------------------------ */
/* MCP client (spec 3.1 baseline; consent before discovery/call)       */
/* ------------------------------------------------------------------ */

export async function mcpRequest(url, method, params, { fetchImpl, consent, trace, budget, id = 1 } = {}) {
  const origin = new URL(url).origin;
  const approved = await consent.request({
    origin,
    purpose: `MCP ${method} on a third-party MCP server`,
    preview: JSON.stringify({ method, params }).slice(0, 300),
  });
  await trace?.log("consent", { origin, mcp: method, approved });
  if (!approved) throw new RuntimeError("consent_declined", `Visitor declined MCP contact with ${origin}.`);
  budget?.remoteCall(origin);
  const fetchFn = fetchImpl || globalThis.fetch;
  const res = await fetchFn(url, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
  });
  if (!res.ok) throw new RuntimeError("mcp_http_error", `MCP HTTP ${res.status}`);
  const data = await res.json();
  if (data.error) throw new RuntimeError("mcp_error", `MCP error: ${data.error.message || JSON.stringify(data.error)}`);
  return data.result;
}

export async function mcpListTools(url, opts) {
  await mcpRequest(url, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "taniplan-runtime", version: "1.0.0" } }, opts);
  return mcpRequest(url, "tools/list", {}, { ...opts, id: 2 });
}

export async function mcpCallTool(url, name, args, opts) {
  return mcpRequest(url, "tools/call", { name, arguments: args }, { ...opts, id: 3 });
}

/* ------------------------------------------------------------------ */
/* BYOK inference loop (spec 4): OpenAI-compatible, streaming, tools   */
/* ------------------------------------------------------------------ */

export function buildToolSchemas(network, registry) {
  const schemas = [];
  for (const tool of network.tools) {
    if (tool.function) {
      schemas.push({
        type: "function",
        function: {
          name: tool.name,
          description: tool.function.description,
          parameters: tool.function.parameters || { type: "object", properties: { request: { type: "string" } }, required: ["request"] },
        },
      });
    }
  }
  for (const action of registry.describe()) {
    schemas.push({
      type: "function",
      function: { name: `website_${action.name}`, description: action.description, parameters: action.parameters },
    });
  }
  return schemas;
}

async function readSseStream(res, onDelta) {
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let content = "";
  const toolCalls = new Map();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() || "";
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith("data:")) continue;
      const payload = trimmed.slice(5).trim();
      if (payload === "[DONE]") continue;
      let json;
      try { json = JSON.parse(payload); } catch { continue; }
      const delta = json.choices?.[0]?.delta;
      if (!delta) continue;
      if (delta.content) {
        content += delta.content;
        onDelta?.(delta.content);
      }
      for (const tc of delta.tool_calls || []) {
        const idx = tc.index ?? 0;
        const existing = toolCalls.get(idx) || { id: tc.id || `call-${idx}`, type: "function", function: { name: "", arguments: "" } };
        if (tc.id) existing.id = tc.id;
        if (tc.function?.name) existing.function.name += tc.function.name;
        if (tc.function?.arguments) existing.function.arguments += tc.function.arguments;
        toolCalls.set(idx, existing);
      }
    }
  }
  return { content, toolCalls: [...toolCalls.values()] };
}

export async function runByokChat({ network, registry, router, model, apiKey, messages, dispatchAgentTool, trace, budget, fetchImpl, onDelta }) {
  if (!apiKey) {
    throw new RuntimeError("setup_error", "BYOK is selected but no API key is saved. Add a key in AI model settings, or switch back to the local engine. No model call was made.");
  }
  if (!router) throw new RuntimeError("setup_error", "No router base URL configured. No model call was made.");
  const fetchFn = fetchImpl || globalThis.fetch;
  const tools = buildToolSchemas(network, registry);
  const history = [...messages].slice(-24);
  await trace?.log("router_selected", { router, model, mode: "byok" });
  for (let step = 0; step < (budget?.maxSteps ?? 12); step++) {
    budget?.step();
    const res = await fetchFn(`${router.replace(/\/$/, "")}/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({ model, messages: history, tools, stream: true, max_tokens: 2048 }),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new RuntimeError("router_error", `Router refused the request (HTTP ${res.status}). ${text.slice(0, 200)}`);
    }
    const { content, toolCalls } = await readSseStream(res, onDelta);
    if (!toolCalls.length) {
      await trace?.log("byok_final", { chars: content.length });
      return { content, history };
    }
    history.push({ role: "assistant", content: content || null, tool_calls: toolCalls });
    for (const call of toolCalls) {
      let args = {};
      try { args = JSON.parse(call.function.arguments || "{}"); } catch { args = {}; }
      await trace?.log("byok_tool_call", { name: call.function.name });
      const outcome = await dispatchAgentTool(call.function.name, args);
      history.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(outcome).slice(0, 6000) });
    }
  }
  throw new RuntimeError("over_budget", "BYOK loop exceeded its step budget without a final answer.");
}

/* ------------------------------------------------------------------ */
/* Deterministic local engine: the published default inference path    */
/* ------------------------------------------------------------------ */

export function composePlan({ crop, inputs, weather, peerVerdict, budgetResult, plantingDate }) {
  const risks = [];
  if (weather?.status !== "succeeded") risks.push("Live weather was unavailable, so the water plan uses crop need only. Re-run when weather loads.");
  if (peerVerdict?.result?.verdict === "wet") risks.push("Peer rain desk flags flood risk in the best window. Use raised beds or delay.");
  if (peerVerdict?.result?.verdict === "dry") risks.push("Peer rain desk flags a dry window. Secure irrigation before planting.");
  if (budgetResult?.result?.budget_status === "over") risks.push("Estimated cost is over your private budget cap. Reduce area or phase the planting.");
  const harvestStart = addDays(plantingDate, crop.daysToHarvest[0]);
  const harvestEnd = addDays(plantingDate, crop.daysToHarvest[1]);
  return {
    crop: crop.name,
    plantingDate,
    harvestWindow: [harvestStart, harvestEnd],
    inputs,
    weather: weather?.result || null,
    peerVerdict: peerVerdict?.result || null,
    budget: budgetResult?.result || null,
    risks,
    nextSteps: [
      "Prepare beds and drainage before the planting window.",
      "Buy seed and fertilizer from the shopping list; re-check local prices.",
      "Verify this plan with your local extension officer before spending.",
    ],
  };
}

export function addDays(isoDate, days) {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export async function runLocalPlan({ input, registry, network, links, peerUrlOverride, consent, trace, budget, fetchImpl, allowedPeers }) {
  const sly = {
    farm_name: input.farmName || "",
    budget_cap_idr: input.budgetCapIdr ?? null,
    crop_name: input.cropId,
  };
  budget.invokeAgent("tani_concierge");
  try {
    budget.step();
    await trace.log("agent_call", { agent: "crop_planner", via: "tani_concierge" });
    const cropRes = await registry.dispatch("lookup_crop", { cropId: input.cropId });
    if (cropRes.status !== "succeeded") return { status: "error", error: cropRes.error, slyWithheld: [] };
    const crop = cropRes.result;

    await trace.log("agent_call", { agent: "weather_scout", via: "tani_concierge" });
    const weatherRes = await registry.dispatch("open_meteo_forecast", {
      lat: input.lat, lon: input.lon, days: 16,
    });
    const rainSeries = weatherRes.status === "succeeded" ? weatherRes.result.dailyRainMm : [];
    sly.rain_series = rainSeries;

    await trace.log("agent_call", { agent: "crop_planner", action: "calc_inputs" });
    const inputsRes = await registry.dispatch("calc_inputs", {
      cropId: input.cropId,
      areaM2: input.areaM2,
      plantingDate: input.plantingDate,
      forecastRainMm: weatherRes.status === "succeeded" ? weatherRes.result.totalRainMm : 0,
      forecastDays: weatherRes.status === "succeeded" ? weatherRes.result.dailyRainMm.length : 0,
    });
    if (inputsRes.status !== "succeeded") return { status: "error", error: inputsRes.error, slyWithheld: [] };

    let peerVerdict = null;
    let slyWithheld = [];
    const peerUrl = peerUrlOverride || links?.networks?.taniplan?.cuaca_desk;
    if (peerUrl && rainSeries.length) {
      try {
        const peer = await loadPeerNetwork(peerUrl, { fetchImpl, consent, trace, budget, allowedPeers });
        const front = network.tools.find((t) => t.name === "tani_concierge");
        const allowList = front?.allow?.to_downstream?.sly_data || [];
        peerVerdict = await runPeerDeterministic(
          peer,
          { cropName: crop.name, region: input.regionLabel || "coarse region", dailyRainMm: rainSeries, waterNeedMmPerWeek: crop.waterNeedMmPerWeek, floodThresholdMmPerDay: crop.floodThresholdMmPerDay },
          { sly, allowList, trace, budget }
        );
        slyWithheld = peerVerdict.withheld || [];
        if (peerVerdict.slyOut?.window_verdict) sly.window_verdict = peerVerdict.slyOut.window_verdict;
      } catch (err) {
        await trace.log("peer_failed", { error: String(err?.message || err), code: err?.code || "peer_error" });
        peerVerdict = { status: "error", error: String(err?.message || err) };
      }
    }

    await trace.log("agent_call", { agent: "budget_clerk", via: "tani_concierge" });
    const budgetRes = await registry.dispatch("calc_budget", {
      seedKg: inputsRes.result.seedKg,
      ureaKg: inputsRes.result.fertilizerProducts.ureaKg,
      sp36Kg: inputsRes.result.fertilizerProducts.sp36Kg,
      kclKg: inputsRes.result.fertilizerProducts.kclKg,
      areaM2: input.areaM2,
      budgetCapIdr: input.budgetCapIdr ?? null,
      priceOverrides: input.priceOverrides || {},
    });

    const plan = composePlan({
      crop,
      inputs: inputsRes.result,
      weather: weatherRes,
      peerVerdict,
      budgetResult: budgetRes,
      plantingDate: input.plantingDate,
    });
    await trace.log("plan_composed", { crop: crop.id, peerOk: peerVerdict?.status === "succeeded" });
    return { status: "succeeded", plan, slyWithheld, receipt: trace.receipt() };
  } finally {
    budget.leaveAgent();
  }
}

export function localChatReply(text, plan) {
  const t = (text || "").toLowerCase();
  if (!plan) return "Fill the planting form and press “Build my plan”, or ask me about a crop, the weather, or costs. I compute numbers with site actions, never by guessing.";
  if (t.includes("cost") || t.includes("budget") || t.includes("price")) {
    return plan.budget ? `Estimated input cost is IDR ${plan.budget.totalIdr.toLocaleString("en-US")} (seed, fertilizer and labour from editable assumptions). Status against your private cap: ${plan.budget.budget_status}.` : "I do not have a budget estimate yet. Build a plan first.";
  }
  if (t.includes("rain") || t.includes("weather") || t.includes("window")) {
    return plan.peerVerdict ? `Peer rain desk verdict: ${plan.peerVerdict.verdict}. ${plan.peerVerdict.reasons.join(" ")}` : "The peer rain desk did not answer in this run, so I cannot judge the window. The plan above uses crop water need only.";
  }
  if (t.includes("harvest")) return `Expected harvest window for ${plan.crop}: ${plan.harvestWindow[0]} to ${plan.harvestWindow[1]}.`;
  return `Plan ready for ${plan.crop}: plant ${plan.plantingDate}, harvest ${plan.harvestWindow[0]}–${plan.harvestWindow[1]}. See the plan card for seed, fertilizer, water and budget numbers, each computed by a site action.`;
}
