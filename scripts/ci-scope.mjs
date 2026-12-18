import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

// The ci.yml jobs a pull request runs only when its change can affect them;

export const SELECTABLE_JOBS = [
  "build", "vitest", "release-verification", "behavior-evals", "packaged-server", "windows-cua", "ui-smoke", "browser-identity", "browser-driver",
];


const SERVER_CHECKS = [
  "build", "host-tests", "behavior-evals", "packaged-server", "ui-smoke", "browser-identity", "browser-driver", ];
const EVERY_CHECK = [...SERVER_CHECKS, "windows-cua", "release-verification", ];

/** What a pull request's change in each area can affect. */
export const AREA_CHECKS = {
  docs: ["docs-tests"],
  locales: ["build", "locale-tests"],
  web: ["build", "renderer-tests", "ui-smoke"],
  "release-verification": ["release-verification"],
  "script-tests": ["host-tests", "ui-smoke", "browser-identity"],
  server: SERVER_CHECKS,
  desktop: SERVER_CHECKS,
  // The Windows CUA job starts these the way the installed app does, then lends the PC's screen through them.
  "windows-computer-control": [...SERVER_CHECKS, "windows-cua"],
  // The announcements file and its pictures: static validates them (scripts/check-announcements.mjs), and nothing else
  // reads them but the server's bundled copy, which that check covers.
  announcements: [],
  everything: EVERY_CHECK,
};

/** Focused suites selected for documentation or translation changes. */
export const VITEST_SUBSETS = {
  "renderer-tests": { part: "renderer tests", files: ["src/"], shards: 2, nodeTests: false },
  "locale-tests": {
    part: "locale tests",
    files: [
      "src/",
      "electron/cua-launch.test.mjs",
      "electron/cua-windows-isolation.test.mjs",
      "electron/menu.test.mjs",
      "electron/phone-key-credential.test.mjs",
      "electron/updater.test.mjs",
      "electron/github-updater.test.mjs",
      "electron/update-stage.test.mjs",
      "scripts/generate-locale.test.mjs",
      "scripts/release/preflight.test.ts",
      "scripts/testing/bot-tools-ui.e2e.test.ts",
      "scripts/testing/key-readback.e2e.test.ts",
      "scripts/testing/one-workspace-ui.e2e.test.ts",
      "scripts/testing/rail-profile-ui.e2e.test.ts",
      "scripts/testing/secret-card-descriptions.test.ts",
      "scripts/testing/team-conversation-share-ui.e2e.test.ts",
      "scripts/testing/team-private-default-ui.e2e.test.ts",
      "scripts/testing/team-side-switch-ui.e2e.test.ts",
      "server/body-thread-guards.e2e.test.ts",
      "server/retired-workspaces.e2e.test.ts",
      "server/legacy-workspace-history.e2e.test.ts",
      "server/continuous-chat-capabilities.test.ts",
      "server/routine-failure-report.test.ts",
      "server/drivers/pi-tool-review.test.ts",
      "shared/app-protocol.test.ts",
      "server/cloud-connections.e2e.test.ts",
      "server/cloud-lending-browser.e2e.test.ts",
      "server/cloud-lending-chrome.e2e.test.ts",
      "server/cloud-lending-memory.e2e.test.ts",
      "server/cloud-lending.e2e.test.ts",
      "server/cloud-personal-slack.e2e.test.ts",
      "server/cloud-send-kinds.e2e.test.ts",
      "server/cloud-send-move.e2e.test.ts",
      "server/cloud-send-rooms.e2e.test.ts",
      "server/cloud-send-routine-merge.e2e.test.ts",
      "server/cloud-send-store.e2e.test.ts",
      "server/cloud-send.e2e.test.ts",
      "server/cloud-team-asker-owns.e2e.test.ts",
      "server/cloud-team-away.e2e.test.ts",
      "server/cloud-team-board.e2e.test.ts",
      "server/cloud-team-box-audience.e2e.test.ts",
      "server/cloud-team-browser.e2e.test.ts",
      "server/cloud-team-check-backs.e2e.test.ts",
      "server/cloud-team-connections.e2e.test.ts",
      "server/cloud-team-conversation-share.e2e.test.ts",
      "server/cloud-team-engine-homes.e2e.test.ts",
      "server/cloud-team-files.e2e.test.ts",
      "server/cloud-team-gateway-mcp.e2e.test.ts",
      "server/cloud-team-inbox.e2e.test.ts",
      "server/cloud-team-included-hosting.e2e.test.ts",
      "server/cloud-team-mausbot-reach.e2e.test.ts",
      "server/cloud-team-member-secrets.e2e.test.ts",
      "server/cloud-team-new-chat-private.e2e.test.ts",
      "server/cloud-team-onepassword.e2e.test.ts",
      "server/cloud-team-open-reach.e2e.test.ts",
      "server/cloud-team-own-key-apps.e2e.test.ts",
      "server/cloud-team-owners.e2e.test.ts",
      "server/cloud-team-people.e2e.test.ts",
      "server/cloud-team-per-person.e2e.test.ts",
      "server/cloud-team-phones.e2e.test.ts",
      "server/cloud-team-pictures.e2e.test.ts",
      "server/cloud-team-presence.e2e.test.ts",
      "server/cloud-team-privacy-holes.e2e.test.ts",
      "server/cloud-team-private-default.e2e.test.ts",
      "server/cloud-team-private.e2e.test.ts",
      "server/cloud-team-profile.e2e.test.ts",
      "server/cloud-team-slack.e2e.test.ts",
      "server/cloud-team-published-apps.e2e.test.ts",
      "server/cloud-team-requests.e2e.test.ts",
      "server/cloud-team-routines.e2e.test.ts",
      "server/cloud-team-setup-request.e2e.test.ts",
      "server/cloud-team-templates.e2e.test.ts",
      "server/cloud-team.e2e.test.ts",
      "server/host/brief-words.test.ts",
      "server/host/lending-lifts.test.ts",
      "server/move-chosen-bots.e2e.test.ts",
      "server/one-home-keep.e2e.test.ts",
      "server/one-home-outdated.e2e.test.ts",
      "server/one-home-retry.e2e.test.ts",
      "server/one-home-session.e2e.test.ts",
      "server/one-home-trial-key.e2e.test.ts",
      "server/one-home-two-desks.e2e.test.ts",
      "server/one-home.e2e.test.ts",
      "server/parked-cards.e2e.test.ts",
      "server/question-cards.e2e.test.ts",
      "server/shared-computers.e2e.test.ts",
      "server/shared-computers.gate.test.ts",
      "server/team-move.e2e.test.ts",
      "server/workspace-banner.e2e.test.ts",
      "scripts/server-locale-plugin.test.ts",
      "server/server-lines.test.ts",
      "server/automation-reports.test.ts",
      "server/incidents.test.ts",
      "server/routine-run-card.test.ts",
      "server/host/chief-notices-retry.test.ts",
      "server/connector-card-text.test.ts",
      "server/host/secret-cards.test.ts",
      "server/notify.test.ts",
      "server/room-lines.test.ts",
      "server/post-to-room.test.ts",
      "server/teammate-lines.test.ts",
      "server/chat-notices.test.ts",
      "server/recall-disclosure.test.ts",
      "server/routine-cron-text.test.ts",
      "server/routine-cron-text-zh.test.ts",
      "server/routine-requests.test.ts",
      "server/cloud-send-arrived.test.ts",
      "server/cloud-team-bot-access.e2e.test.ts",
      "server/room-thread-summaries.e2e.test.ts",
      "server/cloud-team-one-answer.e2e.test.ts",
      "server/cloud-team-preference.e2e.test.ts",
      "server/cloud-team-rules.e2e.test.ts",
      "server/cloud-team-rules-running-turn.e2e.test.ts",
      "server/outside-work-threads.e2e.test.ts",
      "server/own-home.e2e.test.ts",
      "server/places-elsewhere.e2e.test.ts",
      "server/question-routing.e2e.test.ts",
      "server/team-protocol.e2e.test.ts",
      "server/team-small-fixes.e2e.test.ts",
      "server/team-phone-data.e2e.test.ts",
      "server/team-refused-handoff.e2e.test.ts",
      "scripts/ci-workflow.test.ts",
      "scripts/pre-push-check.test.ts",
      "server/host/wait-words.test.ts",
      "server/place-inbox.e2e.test.ts",
      "server/cloud-team-conversation-share.e2e.test.ts",
      "server/cloud-team-first-look.e2e.test.ts",
      "server/cloud-team-mausbot-own-chat.e2e.test.ts",
      "server/email/host.test.ts",
      "server/email/inline-images.test.ts",
      "server/host/outside-lineage.test.ts",
      "server/memory-move.test.ts",
      "server/outside-lineage.e2e.test.ts",
      "server/same-name-mentions.e2e.test.ts",
      "server/skill-switch.test.ts",
    ],
    shards: 2,
    nodeTests: true,
  },
  "docs-tests": {
    part: "docs tests",
    files: ["src/locales/vocabulary.test.ts"],
    shards: 1,
    nodeTests: false,
  },
};


export const SRC_OUTSIDE_RENDERER = [
  "src/components/app/app-frame-host.ts",
  "src/lib/citations.ts",
  "src/lib/composer-attachments.ts",
  "src/lib/peer-message.ts",
  "src/lib/random-uuid.ts",
  "src/lib/receipts.ts",
  "src/lib/relay-server.ts",
];

export const DOCS = /^(?:[^/]+\.md|docs\/.+|\.github\/(?:FUNDING\.yml|pull_request_template\.md))$/;

// The first matching rule names a path's area; a path no rule names can affect
// anything. English is the source every test reads, so en.json is web.
const AREAS = [
  [DOCS, "docs"],
  [/^(?:apps\/)?docs\//, "docs"],
  [/^scripts\/testing\/regression-summary\.(?:mjs|test\.ts)$/, "release-verification"],
  [/^scripts\/release\/(?:installed-acceptance|verify-upgrade|desktop-verification|check-evidence|ci-context|evidence\.node-test)\.mjs$/, "release-verification"],
  [/^scripts\/.+\.test\.[cm]?[jt]sx?$/, "script-tests"],
  [/^native\/file-guard\/|^scripts\/prepare-file-guard\.mjs$/, "windows-computer-control"],
  [/^src\/locales\/(?:(?!en\.json$)[^/]+\.json|[^/]+\.test\.ts)$/, "locales"],
  [/^(?:src|public)\/|^dev\/previews\/|^[^/]+-preview\.html$/, "web"],
  [/^(?:server|shared|tests\/evals|skills|ops\/deploy)\/|^(?:Dockerfile|\.dockerignore|compose\.yaml)$/, "server"],
  [/^electron\/(?:cua|cua-failure|cua-connection|capabilities|screen-status|shared-cua-connection|shared-computer-access|lent-screen-tools|lent-screen-failures|paced-typing)\.[cm]js$/, "windows-computer-control"],
  [/^(?:electron|build)\/|^(?:electron-builder\.yml|index\.html|rail\.html)$/, "desktop"],
  [/^announcements\//, "announcements"],
];

export function areaOf(file) {
  if (typeof file !== "string" || /\p{Cc}/u.test(file) || file.split("/").some((part) => !part || part === "." || part === "..")) {
    return "everything";
  }
  if (SRC_OUTSIDE_RENDERER.includes(file)) return "server";
  return AREAS.find(([pattern]) => pattern.test(file))?.[1] ?? "everything";
}

export const FULL_SCOPE = { areas: ["everything"], checks: [...EVERY_CHECK].sort() };


export const MAIN_SCOPE = {
  areas: ["main"],
  checks: [
    "behavior-evals", "browser-identity", "build", "host-tests", "packaged-server",
    "ui-smoke", "release-verification",
  ],
};

/** A commit already verified by the merge queue needs only the static gate. */
export const QUEUED_SCOPE = { areas: ["tested in the merge queue"], checks: [] };

/** A pull request's areas and the checks they select, from its changed files. */
export function selectCiScope(files) {
  const areas = Array.isArray(files) && files.length > 0 ? [...new Set(files.map(areaOf))].sort() : ["everything"];
  if (areas.includes("everything")) return FULL_SCOPE;
  return { areas, checks: [...new Set(areas.flatMap((area) => AREA_CHECKS[area]))].sort() };
}

/** True when two package.json texts differ only in the top-level "version"
 * (the release bump, prepare-release.yml). Anything else that changed, a
 * reordered key included, or text that is not a JSON object, is false. */
export function versionOnlyPackageJson(before, after) {
  let a, b;
  try {
    a = JSON.parse(before);
    b = JSON.parse(after);
  } catch {
    return false;
  }
  const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
  if (!isObject(a) || !isObject(b)) return false;
  if (typeof a.version !== "string" || typeof b.version !== "string" || a.version === b.version) return false;
  const { version: _before, ...restBefore } = a;
  const { version: _after, ...restAfter } = b;
  return JSON.stringify(restBefore) === JSON.stringify(restAfter);
}

/** A push's own diff (before..after) needs no runtime jobs when it is docs
 * only or only bumps package.json's version. `show(rev, path)` reads a file. */
export function selectPushScope(files, show) {
  if (!Array.isArray(files) || files.length === 0) return { runtime: true };
  if (files.every((file) => areaOf(file) === "docs" && DOCS.test(file))) return { runtime: false, checks: ["docs-tests"] };
  if (files.length === 1 && files[0] === "package.json") {
    try {
      if (versionOnlyPackageJson(show("before", "package.json"), show("after", "package.json"))) return { runtime: false, checks: ["build"] };
    } catch { /* unreadable: run everything */ }
  }
  return { runtime: true };
}




export const ALL_OS = ["windows-2022"];

export const WINDOWS_OS = ["windows-2022"];

/** Events that default to the complete suite. */
export const FULL_LANE_EVENTS = ["schedule", "workflow_dispatch"];

/** Which lane an event's run is: a pull request's own areas, main's, or every check on every platform. */
export function laneOf(event) {
  if (event === "pull_request") return "pr";
  if (event === "push" || event === "merge_group") return "main";
  return "full";
}



export const VITEST_SHARDS = { "windows-2022": 8 };

export const VITEST_WORKERS = { "windows-2022": 2 };

/** ci.yml's vitest matrix: every shard of every selected platform, and which e2e files that platform runs. */
export function vitestMatrix(oses) {
  return {
    include: oses.flatMap((os) => Array.from({ length: VITEST_SHARDS[os] }, (_, i) => ({
      os, part: `shard ${i + 1}/${VITEST_SHARDS[os]}`, shard: i + 1, shards: VITEST_SHARDS[os], files: "",
      e2e: "all", node_tests: i === 0, workers: VITEST_WORKERS[os],
    }))),
  };
}

/** What ci.yml runs for a scope on an event whose suite covers `oses`: the
 * selected job ids and the vitest matrix. */
export function ciOutputs({ checks }, oses) {
  const platforms = checks.includes("host-tests") ? oses : [];
  const { include } = vitestMatrix(platforms);
  for (const [check, { part, files, shards, nodeTests }] of Object.entries(VITEST_SUBSETS)) {
    if (check === "renderer-tests" && checks.includes("locale-tests")) continue;
    if (check === "docs-tests" && (checks.includes("renderer-tests") || checks.includes("locale-tests"))) continue;
    if (platforms.includes("windows-2022") || !checks.includes(check)) continue;
    for (let shard = 1; shard <= shards; shard++) {
      include.push({
        os: "windows-2022", part: shards > 1 ? `${part} ${shard}/${shards}` : part, shard, shards,
        files: files.join(" "), e2e: "all", node_tests: nodeTests && shard === 1, workers: VITEST_WORKERS["windows-2022"],
      });
    }
  }
  const jobs = SELECTABLE_JOBS.filter((job) => (job === "vitest" ? include.length > 0
    : job === "windows-cua" ? checks.includes(job) && oses.includes("windows-2022") : checks.includes(job)));
  return {
    jobs,
    vitest_os: oses,

    packaged_server_os: oses,
    // GitHub refuses an empty matrix, so a vitest job its `if` skips keeps the full one.
    vitest_matrix: include.length > 0 ? { include } : vitestMatrix(oses),
  };
}




const SHA = /^[a-f\d]{40}(?:[a-f\d]{24})?$/i;

const git = (args) => execFileSync("git", args, { encoding: "utf8", timeout: 30_000, stdio: ["ignore", "pipe", "pipe"] });

export function changedFiles(range) {
  // Disabling rename detection retains both old and new paths, including deletions.
  const diff = git(["diff", "--name-only", "--no-renames", "-z", range, "--"]);
  if (!diff || !diff.endsWith("\0")) throw new Error("Empty or invalid changed-path output");
  return diff.slice(0, -1).split("\0");
}

export async function github(path) {
  const { GH_TOKEN, GITHUB_REPOSITORY, GITHUB_API_URL = "https://api.github.com" } = process.env;
  if (!GH_TOKEN || !GITHUB_REPOSITORY) throw new Error("GH_TOKEN and GITHUB_REPOSITORY are needed to read CI runs");
  const response = await fetch(`${GITHUB_API_URL}/repos/${GITHUB_REPOSITORY}${path}`, {
    headers: { authorization: `Bearer ${GH_TOKEN}`, accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28" },
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status} reading ${path.split("?")[0]}`);
  return response.json();
}

const ciRuns = async (sha, read = github) => (await read(`/actions/workflows/ci.yml/runs?head_sha=${sha}&per_page=100`)).workflow_runs;

/** Did the commit before this push get a green CI run of its own? Main keeps
 * one run going and one waiting, and a push replaces the waiting run: if the
 * previous commit's run was replaced, its changes were never tested, so this
 * push must run main's checks even when its own diff is docs or a version. */
export async function previousCommitGreen(sha, read = github) {
  for (const run of await ciRuns(sha, read)) {
    if (!["push", "merge_group", ...FULL_LANE_EVENTS].includes(run.event)
      || run.status !== "completed" || run.conclusion !== "success") continue;
    if (run.event !== "workflow_dispatch") return true;
    const { jobs } = await read(`/actions/runs/${run.id}/jobs?per_page=100`);
    const expected = vitestMatrix(ALL_OS).include.map(({ os, part }) => `vitest (${os}, ${part})`);
    if (["CI", ...expected].every((name) => jobs.some((job) => job.name === name && job.conclusion === "success"))) return true;
  }
  return false;
}

/** Did this exact commit pass the CI gate in the merge queue? The queue lands a merge group's own commit, so its run
 * already tested what this push brings; the gate job is read because the push can come before the run has finished. */
async function passedMergeQueue(sha) {
  for (const run of (await ciRuns(sha)).filter((candidate) => candidate.event === "merge_group")) {
    const { jobs } = await github(`/actions/runs/${run.id}/jobs?per_page=100`);
    if (jobs.some((job) => job.name === "CI" && job.conclusion === "success")) return true;
  }
  return false;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const lane = laneOf(process.env.GITHUB_EVENT_NAME);
  let scope = lane === "main" ? MAIN_SCOPE : FULL_SCOPE;
  let vitestOs = lane === "main" ? WINDOWS_OS : ALL_OS;
  if (process.env.GITHUB_EVENT_NAME === "workflow_dispatch") {
    try {
      const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, "utf8"));
      if (event.inputs?.scope === "ui") scope = { areas: ["requested renderer verification"], checks: ["ui-smoke"] };
    } catch (error) {
      console.warn(`CI scope: using all checks because the requested scope is unavailable: ${error.message}`);
    }
  }
  if (lane === "pr") {
    try {
      const { pull_request: pr } = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, "utf8"));
      const base = pr?.base?.sha;
      const head = pr?.head?.sha;
      if (![base, head].every((sha) => typeof sha === "string" && SHA.test(sha))) {
        throw new Error("Missing or invalid pull request commit SHAs");
      }
      const files = changedFiles(`${base}...${head}`);
      scope = selectCiScope(files);
      vitestOs = WINDOWS_OS;
    } catch (error) {
      console.warn(`CI scope: using all checks because the pull request diff is unavailable: ${error.message}`);
    }
  } else if (process.env.GITHUB_EVENT_NAME === "push") {
    // A push to main is scoped by its own commits; the release gate counts only
    // a run of every platform's shards as tested.
    try {
      const { before, after } = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, "utf8"));
      if (![before, after].every((sha) => typeof sha === "string" && SHA.test(sha)) || /^0+$/.test(before)) {
        throw new Error("Missing or invalid push commit SHAs");
      }
      const revs = { before, after };
      const selected = selectPushScope(changedFiles(`${before}..${after}`), (rev, path) => git(["show", `${revs[rev]}:${path}`]));
      if (await passedMergeQueue(after)) {
        scope = QUEUED_SCOPE;
      } else if (!selected.runtime && !(await previousCommitGreen(before))) {
        console.warn(`CI scope: using main's checks because ${before} has no green CI run of its own`);
      } else if (!selected.runtime) {
        scope = { areas: ["docs or version only"], checks: selected.checks };
      }
    } catch (error) {
      console.warn(`CI scope: using main's checks because the push diff or its CI is unavailable: ${error.message}`);
    }
  }
  const outputs = ciOutputs(scope, vitestOs);
  console.log(`CI scope: ${scope.areas.join(", ")} -> ${outputs.jobs.join(", ") || "static checks only"}`);
  
  appendFileSync(
    process.env.GITHUB_OUTPUT,
    Object.entries(outputs).map(([key, value]) => `${key}=${typeof value === "boolean" ? value : JSON.stringify(value)}\n`).join(""),
  );
}
