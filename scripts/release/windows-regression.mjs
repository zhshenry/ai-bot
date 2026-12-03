import { appendFileSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { changedFiles, github, selectCiScope } from "../ci-scope.mjs";

const workflow = "ai-bot-acceptance.yml";
const shaPattern = /^[a-f0-9]{40}$/;
const fullScopes = new Set(["everything", "desktop", "windows-computer-control"]);
const shards = [1, 2, 3, 4, 5, 6, 7, 8];

export function needsReleaseEnvironment(files) {
  return selectCiScope(files).areas.some(area => fullScopes.has(area)) ||
    files.some(file => file.startsWith("server/testing/") || file.startsWith("shared/require-supported-host."));
}

function automaticScope(eventName, event, sha) {
  if (eventName === "workflow_dispatch") return true;
  const base = eventName === "pull_request" ? event.pull_request?.base?.sha : event.before;
  if (!shaPattern.test(base ?? "") || /^0+$/.test(base) || !shaPattern.test(sha)) return true;
  return needsReleaseEnvironment(changedFiles(`${base}..${sha}`));
}

export function windowsRuntime(env, nodeVersion = process.versions.node) {
  const parts = [env.ImageOS, env.ImageVersion, env.RUNNER_ARCH, nodeVersion];
  return parts.every(value => typeof value === "string" && /^[\w.-]+$/.test(value)) ? parts.join("-") : "";
}

function reportName(shard, sha, attempt, runtime) {
  return `ai-bot-vitest-${shard}-${sha}-${attempt}-${runtime}`;
}

export async function findWindowsProof({ repository, sha, runtime, currentRunId, currentAttempt }, read = github) {
  if (!runtime || !shaPattern.test(sha)) return;
  const responses = await Promise.all([workflow, "ci.yml"].map(file => read(`/actions/workflows/${file}/runs?head_sha=${sha}&per_page=100`)));
  const runs = responses.flatMap(value => value.workflow_runs);
  runs.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  for (const run of runs) {
    if (run.head_sha !== sha || run.head_repository?.full_name !== repository || !["push", "schedule", "workflow_dispatch"].includes(run.event)) continue;
    const sameRun = String(run.id) === currentRunId;
    if (!sameRun && run.status !== "completed") continue;
    if (!sameRun && !["success", "failure"].includes(run.conclusion)) return;
    const latest = sameRun ? Math.min(run.run_attempt, Number(currentAttempt) - 1) : run.run_attempt;
    for (let attempt = latest; attempt >= 1; attempt--) {
      const { jobs } = await read(`/actions/runs/${run.id}/attempts/${attempt}/jobs?per_page=100`);
      const matrix = jobs.filter(job => /^(?:windows-vitest|vitest \(windows-2022, shard )/.test(job.name) && job.conclusion !== "skipped");
      if (matrix.some(job => job.conclusion !== "success" ||
          !job.steps?.some(step => ["Run Windows Vitest shard", "Run tests"].includes(step.name) && step.conclusion === "success"))) return;
      if (!shards.every(shard => matrix.some(job => job.name === `windows-vitest (${shard})` || job.name === `vitest (windows-2022, shard ${shard}/8)`))) continue;
      const { artifacts } = await read(`/actions/runs/${run.id}/artifacts?per_page=100`);
      const reports = new Set(artifacts.filter(item => item.expired === false && item.size_in_bytes > 0).map(item => item.name));
      if (shards.every(shard => reports.has(reportName(shard, sha, attempt, runtime)))) return { id: run.id, attempt };
      console.warn("Earlier Windows shard reports do not all match this image, architecture, Node and attempt; a full suite is required.");
      return;
    }
  }
}

async function plan(env, runtime) {
  try {
    const event = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, "utf8"));
    if (!automaticScope(env.GITHUB_EVENT_NAME, event, env.GITHUB_SHA)) return { mode: "development" };
    const repository = env.GITHUB_REPOSITORY;
    const proof = await findWindowsProof({ repository, sha: env.GITHUB_SHA, runtime,
      currentRunId: env.GITHUB_RUN_ID, currentAttempt: env.GITHUB_RUN_ATTEMPT });
    if (proof) return { mode: "reuse", ...proof };
  } catch (error) {
    console.warn(`Windows acceptance could not verify the change scope or an earlier run: ${error.message}. Running the full suite.`);
  }
  return { mode: "test", id: env.GITHUB_RUN_ID, attempt: env.GITHUB_RUN_ATTEMPT };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const env = process.env;
  const runtime = windowsRuntime(env);
  if (process.argv[2] === "report") {
    appendFileSync(env.GITHUB_OUTPUT, `name=${reportName(process.argv[3], env.GITHUB_SHA, env.GITHUB_RUN_ATTEMPT, runtime || "unverified")}\n`);
  } else {
    const result = await plan(env, runtime);
    appendFileSync(env.GITHUB_OUTPUT, `mode=${result.mode}\nrun_id=${result.id ?? ""}\nattempt=${result.attempt ?? ""}\n`);
    const summary = result.id
      ? `Windows Vitest: ${result.mode}. [Run ${result.id}, attempt ${result.attempt}](${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}/actions/runs/${result.id}/attempts/${result.attempt}).`
      : "Development checks for this change run in CI.";
    appendFileSync(env.GITHUB_STEP_SUMMARY, summary + "\n");
  }
}
