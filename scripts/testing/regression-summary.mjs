import { appendFileSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

export function regressionSummary(reports) {
  if (!reports.length) throw new Error("At least one Vitest report is required.");
  const files = new Map();
  const failures = [];
  const counts = { passed: 0, failed: 0, pending: 0, todo: 0 };
  for (const report of reports) {
    if (!Array.isArray(report.testResults)) throw new Error("Expected a Vitest JSON report.");
    for (const key of Object.keys(counts)) {
      const field = { passed: "numPassedTests", failed: "numFailedTests", pending: "numPendingTests", todo: "numTodoTests" }[key];
      counts[key] += report[field] ?? 0;
    }
    for (const file of report.testResults) {
      const name = file.name.replaceAll("\\", "/").replace(/^.*\/ai-bot\/ai-bot\//, "");
      if (files.has(name)) throw new Error(`Duplicate test file: ${name}; do not combine attempts or overlapping runs.`);
      files.set(name, { name, seconds: Math.max(0, (file.endTime - file.startTime) / 1000), status: file.status });
      const failed = (file.assertionResults ?? []).filter(row => row.status === "failed");
      if (!failed.length && file.status === "failed") failures.push({file: name, kind: "suite"});
      for (const row of failed) {
        const message = row.failureMessages?.join("\n") ?? "";
        const kind = /timed out|timeout exceeded/i.test(message) ? "timeout" : /AssertionError/.test(message) ? "assertion" : "other";
        failures.push({file: name, test: row.fullName, durationMs: row.duration, kind});
      }
    }
  }
  const ordered = [...files.values()].sort((a, b) => b.seconds - a.seconds || a.name.localeCompare(b.name));
  return { reports: reports.length, files: files.size, ...counts, failures, slowest: ordered.slice(0, 20) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const summary = regressionSummary(process.argv.slice(2).map(file => JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, ""))));
  const env = process.env;
  const context = {run: env.GITHUB_RUN_ID, attempt: env.GITHUB_RUN_ATTEMPT, commit: env.GITHUB_SHA,
    image: env.ImageVersion, node: process.version, platform: process.platform, arch: process.arch};
  console.log(JSON.stringify({context, ...summary}, null, 2));
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY,
    `\n### Vitest results and slowest files\n\n${summary.passed} passed; ${summary.failed} failed; ${summary.pending} pending; ${summary.todo} todo.\n\n` +
    "| File | Seconds | Status |\n| --- | ---: | --- |\n" +
    summary.slowest.map(file => `| ${file.name} | ${file.seconds.toFixed(2)} | ${file.status} |\n`).join(""));
}
