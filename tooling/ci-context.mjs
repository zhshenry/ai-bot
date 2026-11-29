import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
const directory = ".aibot-scratch/verify-evidence/ai-bot-acceptance";
mkdirSync(directory, { recursive: true });
const git = args => execFileSync("git", args, { encoding: "utf8" }).trim();
writeFileSync(directory + "/context.json", JSON.stringify({ repository: "zhshenry/ai-bot", event: process.env.GITHUB_EVENT_NAME, runId: process.env.GITHUB_RUN_ID, attempt: process.env.GITHUB_RUN_ATTEMPT, tested: git(["rev-parse", "HEAD"]), parents: git(["show", "-s", "--format=%P", "HEAD"]).split(" "), head: process.env.AI_BOT_CI_HEAD_SHA, base: process.env.AI_BOT_CI_BASE_SHA, createdAt: new Date().toISOString() }, null, 2) + "\n");
