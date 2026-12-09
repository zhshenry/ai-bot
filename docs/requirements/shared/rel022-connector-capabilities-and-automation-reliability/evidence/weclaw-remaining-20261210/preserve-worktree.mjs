import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
const archive = resolve(".aibot-scratch/archive/weclaw-remaining-grokbuild-20261210");
const original = resolve("C:/Myself/vibe_coding/worktrees/rel022-weclaw-remaining-20261209");
const inventory = JSON.parse(readFileSync(join(archive, "inventory.json"), "utf8"));
const hash = file => createHash("sha256").update(readFileSync(file)).digest("hex");
for (const item of inventory.files) {
  if (!item.incoming) { assert(!existsSync(join(original, item.file))); continue; }
  assert.equal(hash(join(original, item.file)), item.incoming, `Original changed: ${item.file}`);
  assert.equal(hash(join(archive, "grokbuild", item.file)), item.incoming, `Backup mismatch: ${item.file}`);
}
const ignored = [];
function preserve(folder) {
  const source = join(original, ".aibot-scratch", folder);
  if (!existsSync(source)) return;
  for (const entry of readdirSync(source, { withFileTypes: true })) {
    const relative = join(folder, entry.name);
    if (entry.isDirectory()) preserve(relative);
    else if (entry.isFile()) { const file = join(original, ".aibot-scratch", relative), destination = join(archive, "scratch", relative); mkdirSync(dirname(destination), { recursive: true }); copyFileSync(file, destination); assert.equal(hash(file), hash(destination)); ignored.push({ file: relative, sha256: hash(destination) }); }
  }
}
preserve("verify-evidence"); preserve("verify-tools");
writeFileSync(join(archive, "preservation.json"), JSON.stringify({ original, checkedAt: new Date().toISOString(), filesVerified: inventory.files.length, ignored, generatedBuild: "Reproducible generated build only; source and original evidence retained separately." }, null, 2));
console.log(JSON.stringify({ filesVerified: inventory.files.length, ignoredPreserved: ignored.length }));
