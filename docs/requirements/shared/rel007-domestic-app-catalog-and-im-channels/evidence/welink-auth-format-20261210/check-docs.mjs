import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
const folder = resolve("docs/requirements/shared/rel007-domestic-app-catalog-and-im-channels");
let checked = 0;
for (const name of ["welink-auth-format-20261210.md"]) {
  const file = resolve(folder, name);
  for (const match of readFileSync(file, "utf8").matchAll(/\]\(([^)]+)\)/g)) {
    const target = match[1].split("#")[0]; if (!target || /^[a-z]+:/i.test(target)) continue;
    assert(existsSync(resolve(dirname(file), target)), `${name}: missing ${target}`); checked++;
  }
}
const evidence = resolve(folder, "evidence/welink-auth-format-20261210");
const { createHash } = await import("node:crypto");
const index = JSON.parse(readFileSync(resolve(evidence, "evidence-index.json"), "utf8"));
for (const row of index.files) assert.equal(createHash("sha256").update(readFileSync(resolve(evidence, row.file))).digest("hex"), row.sha256, row.file);
console.log(`WeLink auth: ${checked} documentation links and ${index.files.length} retained evidence hashes verified`);
