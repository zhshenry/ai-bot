import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

const folder = resolve("docs/requirements/shared/rel020-desktop-app-connections-and-checkin");
const document = resolve(folder, "codeai-history-format-20261210.md");
let checked = 0;
for (const match of readFileSync(document, "utf8").matchAll(/\]\(([^)]+)\)/g)) {
  const target = match[1].split("#")[0];
  if (!target || /^[a-z]+:/i.test(target)) continue;
  assert(existsSync(resolve(dirname(document), target)), `Missing ${target}`); checked++;
}
const evidence = resolve(folder, "evidence/codeai-history-format-20261210");
const index = JSON.parse(readFileSync(resolve(evidence, "evidence-index.json"), "utf8"));
for (const file of index.files) assert.equal(createHash("sha256").update(readFileSync(resolve(evidence, file.path))).digest("hex"), file.sha256, file.path);
console.log(`CodeAI history: ${checked} links and ${index.files.length} original evidence hashes verified`);
