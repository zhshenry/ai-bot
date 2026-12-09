import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
const root = resolve("docs/requirements/shared/rel022-connector-capabilities-and-automation-reliability");
let checked = 0;
for (const file of ["proposal.md", "tasks.md", "qa.md", "weclaw-remaining-plan-20261209.md", "weclaw-remaining-implementation-20261210.md"]) {
  const source = resolve(root, file);
  for (const match of readFileSync(source, "utf8").matchAll(/\]\(([^)]+)\)/g)) {
    const target = match[1].split("#")[0];
    if (!target || /^[a-z]+:/i.test(target) || target.includes("{{")) continue;
    assert(existsSync(resolve(dirname(source), decodeURIComponent(target))), `${file}: missing ${target}`); checked++;
  }
}
console.log(`WeClaw documentation: ${checked} local links resolve`);
