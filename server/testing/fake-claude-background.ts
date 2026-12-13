#!/usr/bin/env node
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const args = process.argv.slice(2);
if (args.includes("--version")) { console.log("2.1.220 (Claude Code)"); process.exit(0); }
if (args.includes("--help")) { console.log("Claude Code fixture"); process.exit(0); }
if (args[0] === "auth") { console.log(JSON.stringify({ loggedIn: true, authMethod: "claude.ai" })); process.exit(0); }
const directory = process.env.CLAUDE_CONFIG_DIR!, file = join(directory, "jobs.json");
const jobs = JSON.parse(readFileSync(file, "utf8"));
appendFileSync(join(directory, "calls.jsonl"), JSON.stringify(args) + "\n");
if (args.join(" ") === "agents --json --all") {
  console.log(JSON.stringify(jobs));
  for (const row of jobs) row.startedAt++;
  const stopping = jobs.find((row: { stopPending?: boolean }) => row.stopPending);
  if (stopping) {
    delete stopping.stopPending;
    stopping.state = "stopped";
  }
  writeFileSync(file, JSON.stringify(jobs));
  process.exit(0);
}
const job = jobs.find((row: { id: string }) => row.id === args[1]);
if (!job || args.length !== 2) process.exit(2);
if (args[0] === "logs") console.log("\x1b[32mClaude fixture output\x1b[0m");
else if (args[0] === "stop") {
  job.stopPending = true;
  writeFileSync(file, JSON.stringify(jobs));
} else process.exit(3);
