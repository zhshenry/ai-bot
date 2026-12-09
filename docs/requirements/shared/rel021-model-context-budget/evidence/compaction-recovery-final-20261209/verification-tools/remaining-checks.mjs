import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { command } from "../../../scripts/release/runner-io.mjs";
import { handoff } from "./scope.mjs";

const receipt = JSON.parse(readFileSync(resolve(handoff, "receipt.json"), "utf8"));
const directory = resolve(handoff, "remaining-checks");mkdirSync(directory);
const summary = { scope: "Complete unaffected required checks after the preserved affected-contract failure", status: "running", checks: [] };
for (const required of receipt.requiredChecks.filter(item => ["delegated-budget", "feedback-contracts", "release-tools"].includes(item.name))) {
  const check = { ...required, status: "running", startedAt: new Date().toISOString(), log: `${required.name}.log` };
  summary.checks.push(check);writeFileSync(resolve(directory, "summary.json"), JSON.stringify(summary, null, 2));
  try { await command(process.cwd(), required.argv, resolve(directory, check.log));check.status = "passed"; }
  catch (error) { check.status = "failed";check.error = String(error); }
  check.finishedAt = new Date().toISOString();writeFileSync(resolve(directory, "summary.json"), JSON.stringify(summary, null, 2));
}
summary.status = summary.checks.every(item => item.status === "passed") ? "passed" : "failed";
writeFileSync(resolve(directory, "summary.json"), JSON.stringify(summary, null, 2));
console.log(JSON.stringify({ status: summary.status, checks: summary.checks.map(({ name, status }) => ({ name, status })) }));
if (summary.status !== "passed") process.exitCode = 1;
