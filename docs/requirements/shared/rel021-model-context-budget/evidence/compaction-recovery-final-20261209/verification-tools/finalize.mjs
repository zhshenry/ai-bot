import { createHash } from "node:crypto";
import { cpSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { documents, evidence, handoff, sources, tests } from "./scope.mjs";

const digest = file => createHash("sha256").update(readFileSync(file)).digest("hex");
const frozen = JSON.parse(readFileSync(resolve(evidence, "manifest.json"), "utf8"));
const drift = frozen.files.filter(item => !documents.includes(item.file) && digest(item.file) !== item.sha256);
if (drift.length) throw new Error(`Product sources changed: ${drift.map(item => item.file).join(", ")}`);
const receipt = JSON.parse(readFileSync(resolve(handoff, "receipt.json"), "utf8"));
const remaining = JSON.parse(readFileSync(resolve(handoff, "remaining-checks/summary.json"), "utf8"));
const release = JSON.parse(readFileSync(resolve(handoff, "remaining-checks/release-tools-retry.json"), "utf8"));
if (receipt.status !== "failed" || release.status !== "passed" || remaining.checks.slice(0, 2).some(item => item.status !== "passed")) throw new Error("Final status does not match actual checks.");
for (const file of ["remaining-checks.mjs", "release-tool-retry.mjs", "package.json", "finalize.mjs"]) cpSync(resolve(import.meta.dirname, file), resolve(evidence, "verification-tools", file));
const walk = directory => readdirSync(directory, { withFileTypes: true }).flatMap(entry => entry.isDirectory() ? walk(resolve(directory, entry.name)) : [resolve(directory, entry.name)]);
const status = { recordedAt: new Date().toISOString(), requirement: "REL021", handoff: "failed", reason: "8 affected-contract failures in unmodified tool catalogs/snapshots and schema-byte budgets; original receipt retained",
  scopedSourceDrift: [], sourceCount: sources.length + tests.length, documentsAppendedAfterFailedHandoff: documents,
  checks: receipt.checks.map(({ argv, status, log }) => ({ argv, status, log })), remaining: remaining.checks.map(item => item.name === "release-tools" ? { name: item.name, status: release.status, log: `remaining-checks/${release.log}`, original: `remaining-checks/${item.log}` } : { name: item.name, status: item.status, log: `remaining-checks/${item.log}` }),
  files: [...sources, ...tests, ...documents, `${evidence}/final-status.md`].map(file => ({ file, sha256: digest(file) })),
  handoffArtifacts: walk(resolve(handoff)).map(file => ({ file: file.replaceAll("\\", "/"), sha256: digest(file) })),
  notRun: ["Exact-candidate complete Windows", "Installed acceptance", "Real GLM/provider semantic quality"], released: false,
};
writeFileSync(resolve(evidence, "final-hashes.json"), JSON.stringify(status, null, 2));
console.log(JSON.stringify({ handoff: status.handoff, productSourceDrift: drift, sourceCount: status.sourceCount, remainingChecks: status.remaining.map(({ name, status }) => ({ name, status })) }));
