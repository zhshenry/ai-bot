import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
const directory = ".aibot-scratch/verify-evidence/ai-bot-acceptance";
mkdirSync(directory, { recursive: true });
const git = args => execFileSync("git", args, { encoding: "utf8" }).trim();
const env = process.env;
writeFileSync(directory + "/context.json", JSON.stringify({
  repository: "zhshenry/ai-bot",
  event: env.GITHUB_EVENT_NAME,
  runId: env.GITHUB_RUN_ID,
  attempt: env.GITHUB_RUN_ATTEMPT,
  tested: git(["rev-parse", "HEAD"]),
  verifier: env.GITHUB_SHA,
  releaseTag: env.AI_BOT_RELEASE_TAG ?? env.AI_BOT_TARGET_TAG,
  releaseChannel: env.AI_BOT_RELEASE_CHANNEL,
  target: env.AI_BOT_UPGRADE_CANDIDATE,
  parents: git(["show", "-s", "--format=%P", "HEAD"]).split(" "),
  head: env.AI_BOT_CI_HEAD_SHA,
  base: env.AI_BOT_CI_BASE_SHA,
  reusedVitest: env.AI_BOT_VITEST_SOURCE_RUN ? { runId: env.AI_BOT_VITEST_SOURCE_RUN, attempt: env.AI_BOT_VITEST_SOURCE_ATTEMPT } : undefined,
  createdAt: new Date().toISOString(),
}, null, 2) + "\n");
