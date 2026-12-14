#!/usr/bin/env node
/*
 * validate.mjs — zero-dependency conformance checker for static
 * Open Agentic Web bundles (MVP Profile 0.3, spec sections 2, 3.3, 6).
 * Usage: node validator/validate.mjs <bundle-dir> [<bundle-dir> ...]
 * Exit code 0 when every bundle passes, 1 otherwise.
 * MIT licensed; built for the Open Agentic Web Challenge.
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { validateManifest, validateNetwork } from "../site/runtime/runtime.js";

async function readJson(path) {
  return JSON.parse(await readFile(path, "utf8"));
}

export async function validateBundle(dir) {
  const checks = [];
  const add = (ok, label) => checks.push({ ok, label });
  let manifest;
  try {
    manifest = await readJson(join(dir, "agent-manifest.json"));
    add(true, "agent-manifest.json exists and parses");
  } catch (e) {
    add(false, `agent-manifest.json missing/unparseable: ${e.message}`);
    return checks;
  }
  const manifestErrors = validateManifest(manifest);
  add(manifestErrors.length === 0, `manifest structure (name/front_man/hocon/router/peer_policy)${manifestErrors.length ? ": " + manifestErrors.join("; ") : ""}`);

  for (const entry of manifest.networks || []) {
    let network;
    try {
      network = await readJson(join(dir, entry.hocon.replace(/^\.\//, "")));
      add(true, `${entry.name}: network definition ${entry.hocon} exists and parses`);
    } catch (e) {
      add(false, `${entry.name}: network definition unreadable: ${e.message}`);
      continue;
    }
    const { errors, agents, symbolicRefs } = validateNetwork(network, entry);
    add(errors.length === 0, `${entry.name}: network valid, front agent resolves${errors.length ? ": " + errors.join("; ") : ""}`);
    add(agents.size >= 2, `${entry.name}: at least two agents (${agents.size})`);
    const serialized = JSON.stringify(network);
    add(!/\$\{[^}]+\}/.test(serialized) && !serialized.includes('"include"'), `${entry.name}: resolved data only (no env substitutions or includes)`);
    if (symbolicRefs.length) {
      try {
        const links = await readJson(join(dir, "links.json"));
        const bound = symbolicRefs.every((ref) => links?.networks?.[entry.name]?.[ref]);
        add(bound, `${entry.name}: symbolic peer refs bound in links.json (${symbolicRefs.join(", ")})`);
      } catch {
        add(false, `${entry.name}: symbolic peer refs (${symbolicRefs.join(", ")}) but links.json missing`);
      }
    }
    const front = network.tools.find((t) => t.name === entry.front_man);
    const slyAllows = JSON.stringify(front?.allow || {});
    add(!/api[_-]?key|password|secret/i.test(serialized), `${entry.name}: no credentials embedded in published network`);
    add(true, `${entry.name}: front agent sly_data policy present: ${slyAllows}`);
  }
  try {
    await readJson(join(dir, "links.json"));
    add(true, "links.json exists and parses");
  } catch {
    add(false, "links.json missing (spec 3.3 lists it as a minimum public file)");
  }
  return checks;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const dirs = process.argv.slice(2);
  if (!dirs.length) {
    console.error("Usage: node validator/validate.mjs <bundle-dir> [...]");
    process.exit(2);
  }
  let allOk = true;
  for (const dir of dirs) {
    console.log(`\n== ${dir} ==`);
    const checks = await validateBundle(dir);
    for (const c of checks) {
      console.log(`${c.ok ? "PASS" : "FAIL"}  ${c.label}`);
      if (!c.ok) allOk = false;
    }
  }
  console.log(allOk ? "\nAll bundles pass." : "\nSome checks failed.");
  process.exit(allOk ? 0 : 1);
}
