#!/usr/bin/env node
/* Build step: copy the shared runtime + styles into the peer bundle so
 * each origin is self-contained, then validate both bundles. */
import { copyFile, mkdir } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { validateBundle } from "../validator/validate.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
await mkdir(join(root, "peer/runtime"), { recursive: true });
await copyFile(join(root, "site/runtime/runtime.js"), join(root, "peer/runtime/runtime.js"));
await copyFile(join(root, "site/styles.css"), join(root, "peer/styles.css"));
console.log("Copied runtime + styles into peer bundle.");

let ok = true;
for (const dir of ["site", "peer"]) {
  const checks = await validateBundle(join(root, dir));
  for (const c of checks) {
    console.log(`${c.ok ? "PASS" : "FAIL"}  [${dir}] ${c.label}`);
    if (!c.ok) ok = false;
  }
}
process.exit(ok ? 0 : 1);
