import { readFileSync, writeFileSync } from "node:fs";

const directory = ".aibot-scratch/verify-evidence/tool-contracts-20261209";
const files = ["full.tools-list.json", "bridged.tools-list.json"];
const changes = [];
function diff(before, after, path) {
  if (JSON.stringify(before) === JSON.stringify(after)) return;
  if (before && after && typeof before === "object" && typeof after === "object" && !Array.isArray(before) && !Array.isArray(after)) {
    for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) diff(before[key], after[key], `${path}.${key}`);
  } else changes.push({ path, before, after });
}
for (const file of files) {
  const source = `server/drivers/agents-catalog-goldens/${file}`;
  const before = JSON.parse(readFileSync(`${directory}/before/${source}.snapshot`, "utf8"));
  const after = JSON.parse(readFileSync(source, "utf8"));
  const oldTools = new Map(before.tools.map(tool => [tool.name, tool]));
  for (const tool of after.tools) { diff(oldTools.get(tool.name), tool, `${file}.${tool.name}`);oldTools.delete(tool.name); }
  for (const [name, value] of oldTools) changes.push({ path: `${file}.${name}`, before: value, after: null });
}
writeFileSync(`${directory}/golden-diff.json`, JSON.stringify(changes, null, 2));
console.log(JSON.stringify(changes.map(({ path }) => path)));
