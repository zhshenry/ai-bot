import { setTimeout as delay } from "node:timers/promises";
import { previousCommitGreen } from "../ci-scope.mjs";
import { requireCheck } from "./release-assets.mjs";

export async function retryTransient(action, sleep = delay) {
  for (let attempt = 0; ; attempt++) {
    try { return await action(); }
    catch (error) {
      const message = error.stderr || error.message;
      if (attempt >= 2 || /HTTP (?:401|403|404)|forbidden|unauthori[sz]ed|certificate/i.test(message) ||
          !(error.killed || /TLS handshake timeout|ECONNRESET|ETIMEDOUT|connection (?:reset|closed)|timed? out|unexpected EOF|HTTP 50[234]/i.test(message))) throw error;
      await sleep((attempt + 1) * 1000);
    }
  }
}

export async function waitForPreviousCi({ sha, read, sleep = delay, onWait = console.log, isCurrent }) {
  requireCheck(/^[a-f0-9]{40}$/.test(sha), "Expected an exact predecessor SHA.");
  while (!(await previousCommitGreen(sha, read))) {
    if (isCurrent && !await isCurrent()) return false;
    const { workflow_runs: runs } = await read(`/actions/workflows/ci.yml/runs?head_sha=${sha}&per_page=100`);
    requireCheck(runs.some(run => run.head_sha === sha && run.path === ".github/workflows/ci.yml" && run.status !== "completed"),
      `Predecessor ${sha} has no green or active CI; restore its CI before closing.`);
    onWait(`Waiting for predecessor CI: ${sha}`);
    await sleep(15_000);
  }
  return true;
}

export async function cancelRedundantCi({ runId, keepId, repo, read, cancel }) {
  requireCheck(String(runId) !== String(keepId) && [runId, keepId].every(id => /^[1-9]\d*$/.test(String(id))), "Choose distinct CI run IDs.");
  const run = await read(`/actions/runs/${runId}`), keep = await read(`/actions/runs/${keepId}`);
  for (const item of [run, keep]) requireCheck(item.repository?.full_name === repo && item.head_repository?.full_name === repo &&
    item.path === ".github/workflows/ci.yml", "Cancellation requires trusted CI runs.");
  requireCheck(run.head_sha === keep.head_sha && run.status !== "completed", "Cannot cancel a different commit or a completed run: it may be a required predecessor.");
  const green = await previousCommitGreen(keep.head_sha, async endpoint => endpoint.includes("/workflows/")
    ? { workflow_runs: [keep] } : read(endpoint));
  requireCheck(green, "Keep a successful authoritative run before cancelling a duplicate.");
  const current = await read(`/actions/runs/${keepId}`);
  requireCheck(current.run_attempt === keep.run_attempt && current.status === "completed" && current.conclusion === "success", "Retained CI changed before cancellation.");
  await cancel(runId);
}

export async function waitForDocumentationCi({ sha, branch, read, sleep = delay, onWait = console.log }) {
  let missing = 0;
  for (;;) {
    const { workflow_runs: all } = await read(`/actions/workflows/ci.yml/runs?head_sha=${sha}&per_page=100`);
    const runs = all.filter(run => run.head_sha === sha && (!branch || run.head_branch === branch) && run.event === "push" && run.path === ".github/workflows/ci.yml");
    const passed = runs.find(run => run.status === "completed" && run.conclusion === "success");
    if (passed) {
      const { jobs } = await read(`/actions/runs/${passed.id}/attempts/${passed.run_attempt}/jobs?per_page=100`);
      requireCheck(jobs.some(job => job.name === "CI" && job.conclusion === "success") &&
        jobs.some(job => job.name === "vitest (windows-2022, docs tests)" && job.conclusion === "success" && job.steps?.some(step => step.name === "Run tests" && step.conclusion === "success")) &&
        !jobs.some(job => /^vitest .*shard \d\/8/.test(job.name) || /^build(?:\s|$)/.test(job.name) && job.conclusion !== "skipped"),
      "Closing CI did not use the required documentation-only scope; inspect its predecessor before proceeding.");
      const current = await read(`/actions/runs/${passed.id}`);
      requireCheck(current.run_attempt === passed.run_attempt && current.conclusion === "success" &&
        (!branch || current.head_branch === branch && current.head_sha === sha), "Closing CI attempt changed.");
      return { runId: passed.id, attempt: passed.run_attempt, sha, url: passed.html_url };
    }
    requireCheck(!runs.length ? ++missing <= 3 : runs.some(run => run.status !== "completed"), "Closing CI is missing or failed; its commit and evidence are preserved.");
    onWait(`Waiting for documentation CI: ${sha}`);
    await sleep(15_000);
  }
}
