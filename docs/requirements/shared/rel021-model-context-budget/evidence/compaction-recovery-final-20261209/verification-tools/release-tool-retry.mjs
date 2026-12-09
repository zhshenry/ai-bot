import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { command } from "../../../scripts/release/runner-io.mjs";
import { handoff } from "./scope.mjs";

const root = resolve(import.meta.dirname, "../../.."), directory = resolve(root, handoff, "remaining-checks");
const receipt = JSON.parse(readFileSync(resolve(root, handoff, "receipt.json"), "utf8"));
const required = receipt.requiredChecks.find(item => item.name === "release-tools");
const result = { ...required, startedAt: new Date().toISOString(), status: "running", log: "release-tools-retry.log" };
try { await command(root, required.argv, resolve(directory, result.log));result.status = "passed"; }
catch (error) { result.status = "failed";result.error = String(error); }
result.finishedAt = new Date().toISOString();
writeFileSync(resolve(directory, "release-tools-retry.json"), JSON.stringify(result, null, 2));
console.log(JSON.stringify({ status: result.status }));if (result.status !== "passed") process.exitCode = 1;
