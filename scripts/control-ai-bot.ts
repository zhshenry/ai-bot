#!/usr/bin/env -S node --experimental-strip-types
import "../shared/runtime-identity.cjs";
import { fixtureBotDefaults, fixtureReady } from "./testing/fixture-profile.ts";
import { startPiFixture } from "./testing/pi-fixture.ts";
// The ai-bot headless verbs for verifying an isolated fixture. A verb that
// changes something never runs on a server it merely found.
import { spawn, type ChildProcess } from "node:child_process";
import { closeSync, mkdirSync, mkdtempSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs, type ParseArgsOptionsConfig } from "node:util";

import { EXIT, HeadlessError } from "../server/headless/args.ts";
import { runHeadlessCommand } from "../server/headless/main.ts";
import type { handleToolCall, request } from "./mcp-server.ts";
import { launchUi, runControlAiBotUi } from "./testing/control-ai-bot-ui.ts";
import { removeTempDir, waitForExit } from "../server/testing/cleanup.ts";
import { SHUTDOWN_DEADLINE_MS } from "../server/graceful-shutdown.ts";
import { hostTimeout } from "../server/testing/host-timeout.ts";
import { freePortBlock } from "../server/testing/ports.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
/** Outside the bot name pool, so no suite can plan a bot that collides with the
 * starter. */
export const FIXTURE_STARTER_BOT_NAME = "Fixture Starter";
const FAKE_CLI = join(ROOT, "server", "testing", "fake-claude-cli.ts");

export class ControlAiBotError extends HeadlessError {
  constructor(message: string, hint?: string) {
    super(message, EXIT.failed, hint);
  }
}

export interface ControlAiBotDependencies {
  callTool?: typeof handleToolCall;
  request?: typeof request;
  env?: NodeJS.ProcessEnv;
}

export const HELP_UI = `renderer (needs a ui launch handle; every verb takes --ui HANDLE, never discovery):
  node --experimental-strip-types scripts/control-ai-bot.ts ui launch [--entry threads] [--tool-calls JSON] [--mode happy] [--engine codex|acp|cline|copilot|opencode]
  ui snapshot --ui HANDLE [--interactive]
  ui click --ui HANDLE (--ref @eN | --name NAME)
  ui type --ui HANDLE (--ref @eN | --name NAME) --text TEXT
  ui press --ui HANDLE --keys KEYS
  ui screenshot --ui HANDLE --out PATH.png
  ui console --ui HANDLE
  ui eval --ui HANDLE --js CODE
  ui flag --ui HANDLE --set features.NAME=VALUE [--dry-run]
  ui wait-settle --ui HANDLE [--timeout 30]
  ui help`;

export const HELP = `control-ai-bot — the ai-bot headless verbs (docs/headless-cli.md), for verifying a fixture

read-only (every verb also takes --url URL):
  doctor
  bots
  channels
  models
  messages --bot ID [--task ID] [--limit 30]
  messages --channel ID [--task ID] [--limit 30]
  wait --bot ID [--task ID] [--timeout 30] [--for job|turn]
  wait --channel ID [--task ID] [--timeout 30]
  export --thread ID --out DIR
  events --job THREAD_ID --until-settled

mutating (an explicit --url or AI_BOT_URL/AI_BOT_PORT is required):
  new-bot --name NAME [--section TEAM]
  new-channel --name NAME --members ID,ID
  send --bot ID --text TEXT [--task ID] [--dry-run]
  send-channel --channel ID --text TEXT [--task ID] [--dry-run]
  run --bot ID --text TEXT [--wait job|turn|none] [--timeout 5m] [--export DIR]
  interrupt --bot ID [--task ID] [--tree] [--dry-run]
  interrupt --channel ID [--task ID] [--dry-run]
  edit --bot ID --message ID --text TEXT [--task ID] [--dry-run]
  set-model --bot ID --instance ID --model ID [--task ID] [--effort LEVEL] [--dry-run]
  team apply FILE [--dry-run | --check]

${HELP_UI}

isolated fixture:
  node --experimental-strip-types scripts/control-ai-bot.ts launch

Output is JSON. wait defaults to 30 seconds here. launch and ui launch own a temporary fake-engine server until interrupted.`;

const commonOptions = {
  url: { type: "string" },
} satisfies ParseArgsOptionsConfig;

export function parse(
  command: string,
  args: string[],
  options: ParseArgsOptionsConfig = {},
): Record<string, unknown> & { url?: string } {
  try {
    return parseArgs({
      args,
      options: { ...commonOptions, ...options },
      strict: true,
      allowPositionals: false,
    }).values as Record<string, unknown> & { url?: string };
  } catch (error) {
    throw new ControlAiBotError(
      error instanceof Error ? error.message : String(error),
      `run control-ai-bot help for the ${command} syntax`,
    );
  }
}

export async function runControlAiBot(
  argv: string[],
  dependencies: ControlAiBotDependencies = {},
): Promise<unknown> {
  const [command = "help", ...args] = argv;
  if (command === "help" || command === "--help" || command === "-h") return HELP;
  if (command === "launch") throw new ControlAiBotError("launch is available only from the executable CLI");
  if (command === "ui") return runControlAiBotUi(args);
  return runHeadlessCommand(argv, {
    env: dependencies.env ?? process.env,
    ...(dependencies.callTool ? { callTool: dependencies.callTool } : {}),
    ...(dependencies.request ? { request: dependencies.request } : {}),
    requireExplicitForMutations: true,
    defaultWaitMs: 30_000,
  });
}

export interface VerificationServer {
  info: { url: string; pid: number; dataDir: string; logPath: string };
  fixtureDumpPath: string;
  turnTracePath: string;
  turnPromptsPath: string;
  child: ChildProcess;
  close(): Promise<void>;
}

/** A temporary home in `dataDir`, the fake engine's knobs from `parentEnv`, node
 * on PATH, and nothing else from the parent shell or this machine's CLIs. */
export function verificationServerEnvironment(parentEnv: NodeJS.ProcessEnv, dataDir: string, port: number): NodeJS.ProcessEnv {
  const childEnv: NodeJS.ProcessEnv = {};
  const platformKeys = new Set(["SYSTEMROOT", "WINDIR", "COMSPEC", "PATHEXT", "LANG", "LC_ALL", "TZ"]);
  for (const [key, value] of Object.entries(parentEnv)) {
    const normalized = key.toUpperCase();
    if (value && platformKeys.has(normalized)) childEnv[normalized] = value;
  }
  const fixtureTemp = join(dataDir, "tmp");
  Object.assign(childEnv, {
    HOME: dataDir,
    USERPROFILE: dataDir,
    APPDATA: join(dataDir, "AppData", "Roaming"),
    LOCALAPPDATA: join(dataDir, "AppData", "Local"),
    XDG_CONFIG_HOME: join(dataDir, ".config"),
    XDG_CACHE_HOME: join(dataDir, ".cache"),
    XDG_DATA_HOME: join(dataDir, ".local", "share"),
    TEMP: fixtureTemp,
    TMP: fixtureTemp,
    TMPDIR: fixtureTemp,
    HERMES_HOME: join(dataDir, ".hermes"),
    AI_BOT_DATA_DIR: dataDir,
    AI_BOT_PORT: String(port),
    AI_BOT_WEBHOOK_PORT: String(port + 1),
    AI_BOT_TEST_PI_TRACE: join(dataDir, "pi-turn.json"),
    AI_BOT_TEST_PI_PROMPTS: join(dataDir, "pi-prompts.jsonl"),
    // A caller's FAKE_CLAUDE_MODE overrides this below to drive failure paths.
    FAKE_CLAUDE_MODE: parentEnv.FAKE_CLAUDE_MODE || "happy",
    FAKE_CLAUDE_DUMP: join(dataDir, "fake-claude-dump.json"),
    // POSIX resolves the fake CLI's `#!/usr/bin/env node` shebang through PATH;
    // Windows resolves it through spawnCli without a shell.
    PATH: dirname(process.execPath),
    // Without it the server also scans /usr/local/bin and the
    // login shell's PATH, finding a developer's own engine CLIs that CI lacks.
    AI_BOT_TEST_SEALED_PATH: "1",
    // The project's live announcement cards would sit over the corner the UI tests click in.
    AI_BOT_DISABLE_ANNOUNCEMENTS: "1",
    // The bundled model list, as in-process tests use: a downloaded one that differs makes the engines read their status
    // again mid-boot, so what a fixture probes would depend on what is published on main.
    AI_BOT_DISABLE_MODEL_MANIFEST_FETCH: "1",
    // A save of bots.json that serializes only the bots it names is checked against the whole serialization.
    AI_BOT_BOTS_SAVE_CHECK: "1",
  });
  // Windows PowerShell 5.1 stalls on Windows 2022 when its default module paths meet a redirected profile.
  if (process.platform === "win32") childEnv.PSModulePath = join(childEnv.SYSTEMROOT || "C:/Windows", "System32", "WindowsPowerShell", "v1.0", "Modules", "CimCmdlets");
  // The fake engines' knobs are the one thing a caller may script into the child.
  for (const [key, value] of Object.entries(parentEnv)) {
    // FAKE_CLAUDE_DUMP stays the launcher's: assertions read fixtureDumpPath.
    if ((key.startsWith("FAKE_CLAUDE_") || key.startsWith("FAKE_CODEX_TEXT_") || key.startsWith("FAKE_CODEX_COMMAND") || key.startsWith("FAKE_STREAM_") || key === "FAKE_ACP_HANG_ON") && key !== "FAKE_CLAUDE_DUMP" && value) childEnv[key] = value;
  }
  // Enables POST /api/testing/org-library; the route does not exist without it.
  if (parentEnv.AI_BOT_TEST_ORG_LIBRARY_KEY) childEnv.AI_BOT_TEST_ORG_LIBRARY_KEY = parentEnv.AI_BOT_TEST_ORG_LIBRARY_KEY;
  // Enables POST /api/testing/internal-capability for a bot's tool routes; the route refuses without it.
  if (parentEnv.AI_BOT_TEST_INTERNAL_CAPABILITY_KEY) childEnv.AI_BOT_TEST_INTERNAL_CAPABILITY_KEY = parentEnv.AI_BOT_TEST_INTERNAL_CAPABILITY_KEY;
  if (parentEnv.AI_BOT_TEST_FEISHU_ORIGIN && /^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/.test(parentEnv.AI_BOT_TEST_FEISHU_ORIGIN)) childEnv.AI_BOT_TEST_FEISHU_ORIGIN = parentEnv.AI_BOT_TEST_FEISHU_ORIGIN;
for (const key of ["AI_BOT_TEST_WEIXIN_ORIGIN", "AI_BOT_TEST_QQ_ORIGIN", "AI_BOT_TEST_CODEHUB_ORIGIN", "AI_BOT_TEST_OFFICE_ORIGIN", "AI_BOT_TEST_GMAIL_ORIGIN", "AI_BOT_TEST_GITHUB_ORIGIN", "AI_BOT_TEST_WORKBUDDY_ORIGIN", "AI_BOT_TEST_CODEAI_ORIGIN", "AI_BOT_TEST_QODER_CHECKIN_ORIGIN", "AI_BOT_TEST_TRAE_CHECKIN_ORIGIN"] as const) if (parentEnv[key] && /^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/.test(parentEnv[key])) childEnv[key] = parentEnv[key];
  if (parentEnv.AI_BOT_TEST_DESKTOP_CHECKIN === "1" && (childEnv.AI_BOT_TEST_QODER_CHECKIN_ORIGIN || childEnv.AI_BOT_TEST_TRAE_CHECKIN_ORIGIN)) childEnv.AI_BOT_TEST_DESKTOP_CHECKIN = "1";
  if (parentEnv.AI_BOT_TEST_WORKBUDDY_LOCAL === "1") childEnv.AI_BOT_TEST_WORKBUDDY_LOCAL = "1";
  // One log line per browser call and preview frame.
  if (parentEnv.AI_BOT_BROWSER_TIMING === "1") childEnv.AI_BOT_BROWSER_TIMING = "1";
  // The limits of a turn nobody is watching (server/host/unattended-turns.ts), brought within a test's reach.
  for (const key of ["AI_BOT_UNATTENDED_TURN_MAX_MS", "AI_BOT_UNATTENDED_TURN_MAX_REQUESTS", "AI_BOT_UNATTENDED_TURN_MAX_DENIALS", "AI_BOT_LOOP_GUARD_UNATTENDED_STOP_AT"]) if (parentEnv[key]) childEnv[key] = parentEnv[key];
  // Warm summaries' minutes as seconds (server/warm-summary.ts), and the switch that turns them off.
  for (const key of ["AI_BOT_WARM_SUMMARY_TIME_SCALE", "AI_BOT_WARM_SUMMARY"]) if (parentEnv[key]) childEnv[key] = parentEnv[key];
  // A headless server's usage caps (server/usage-caps.ts).
  for (const key of ["AI_BOT_USAGE_CAP_DAILY_USD", "AI_BOT_USAGE_CAP_MONTHLY_USD", "AI_BOT_USAGE_CAP_DAILY_TOKENS", "AI_BOT_USAGE_CAP_MONTHLY_TOKENS", "AI_BOT_USAGE_CAP_STOPS"]) if (parentEnv[key]) childEnv[key] = parentEnv[key];
  // Claude Code's tool search (server/drivers/claude-tool-search.ts): a test turns it off to see a bridged Claude turn.
  if (parentEnv.ENABLE_TOOL_SEARCH) childEnv.ENABLE_TOOL_SEARCH = parentEnv.ENABLE_TOOL_SEARCH;
  // A loopback fake only: the key never reaches a real provider.
  const liveUrl = parentEnv.AI_BOT_OPENAI_LIVE_URL?.trim() ?? "";
  if (/^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(liveUrl)) {
    childEnv.AI_BOT_OPENAI_LIVE_URL = liveUrl;
    if (parentEnv.AI_BOT_OPENAI_LIVE_KEY) childEnv.AI_BOT_OPENAI_LIVE_KEY = parentEnv.AI_BOT_OPENAI_LIVE_KEY;
  }
  // A loopback stand-in for Postiz Cloud only (server/testing/fake-postiz.ts): no test signs in to the real one.
  const postizUrl = parentEnv.AI_BOT_POSTIZ_CLOUD_URL?.trim() ?? "";
  if (/^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(postizUrl)) childEnv.AI_BOT_POSTIZ_CLOUD_URL = postizUrl;
  // Research against loopback stubs only (server/x-research.e2e.test.ts): the relay token crosses only with its stub,
  // and a treg stand-in replaces treg.to, so no test reaches a real relay or treg.
  const xUrl = parentEnv.AI_BOT_CLOUD_X_URL?.trim() ?? "";
  if (/^http:\/\/127\.0\.0\.1:\d{1,5}(?:\/[A-Za-z0-9_-]+)*$/.test(xUrl)) {
    childEnv.AI_BOT_CLOUD_X_URL = xUrl;
    if (parentEnv.AI_BOT_CLOUD_X_TOKEN) childEnv.AI_BOT_CLOUD_X_TOKEN = parentEnv.AI_BOT_CLOUD_X_TOKEN;
  }
  const tregUrl = parentEnv.AI_BOT_TREG_URL?.trim() ?? "";
  if (/^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(tregUrl)) childEnv.AI_BOT_TREG_URL = tregUrl;
  // Loopback only, for harness mechanics: a fake ElevenLabs the measurement
  // substrate can drive without a key. Never a real address.
  const elevenApi = parentEnv.AI_BOT_ELEVENLABS_API?.trim() ?? "";
  if (/^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(elevenApi)) childEnv.AI_BOT_ELEVENLABS_API = elevenApi;
  // Live calls need Pro; without it the fixture refuses a call with 402 needsPro.
  if (parentEnv.AI_BOT_PRO_PLAN?.trim() === "1") childEnv.AI_BOT_PRO_PLAN = "1";
  // Arms the one-shot audio-append failure inside the fixture server.
  if (parentEnv.AI_BOT_TEST_FAIL_AUDIO_APPEND_ONCE) {
    childEnv.AI_BOT_TEST_FAIL_AUDIO_APPEND_ONCE = parentEnv.AI_BOT_TEST_FAIL_AUDIO_APPEND_ONCE;
  }
  // The Claude broker's approval deadline fires on a marker file, not after 15 minutes.
  if (parentEnv.AI_BOT_TEST_APPROVAL_CLOCK === "1") childEnv.AI_BOT_TEST_APPROVAL_CLOCK = "1";
  // The stall watchdog fires on a marker file, not after 20 minutes of silence.
  if (parentEnv.AI_BOT_TEST_STALL_CLOCK === "1") childEnv.AI_BOT_TEST_STALL_CLOCK = "1";
  // Date.now() jumps when a marker file says so, as it does when a suspended machine wakes; timers don't.
  if (parentEnv.AI_BOT_TEST_RESUME_CLOCK === "1") childEnv.AI_BOT_TEST_RESUME_CLOCK = "1";
  // The memory gate runs here too, on the memory a fixture file says this machine has.
  if (parentEnv.AI_BOT_TEST_MEMORY_GATE === "1") childEnv.AI_BOT_TEST_MEMORY_GATE = "1";
  // The first-reply rescue's delay in ms, so a check need not sit through 20 s of silence.
  if (/^\d{1,6}$/.test(parentEnv.AI_BOT_FIRST_REPLY_NOTICE_MS ?? "")) childEnv.AI_BOT_FIRST_REPLY_NOTICE_MS = parentEnv.AI_BOT_FIRST_REPLY_NOTICE_MS;
  // How long a tool call may hold the person's message unread, in ms, so a check need not sit through a minute.
  if (/^\d{1,6}$/.test(parentEnv.AI_BOT_PERSON_FIRST_MS ?? "")) childEnv.AI_BOT_PERSON_FIRST_MS = parentEnv.AI_BOT_PERSON_FIRST_MS;
  // The quiet-status knobs in ms, so a long tool call shows its sign of life without a minute's wait.
  for (const knob of ["AI_BOT_ACP_QUIET_NOTICE_MS", "AI_BOT_ACP_QUIET_TICK_MS"] as const) {
    if (/^\d{1,7}$/.test(parentEnv[knob] ?? "")) childEnv[knob] = parentEnv[knob];
  }
  // The UI checks drive this fixture from a real browser, as `pnpm dev` does; AI_BOT_DEV_TRUST_LOCAL_BROWSER=0 tests the sign-in.
  if (parentEnv.AI_BOT_DEV_TRUST_LOCAL_BROWSER !== "0") childEnv.AI_BOT_DEV_TRUST_LOCAL_BROWSER = "1";
  // Desktop mode: the owner capability the app would hand the server.
  if (parentEnv.AI_BOT_TEST_DESKTOP_OWNER_TOKEN) {
    childEnv.AI_BOT_TEST_DESKTOP_OWNER_TOKEN = parentEnv.AI_BOT_TEST_DESKTOP_OWNER_TOKEN;
    childEnv.AI_BOT_DESKTOP_PARENT = "1";
    if (parentEnv.AI_BOT_TEST_DESKTOP_PAGES_ACCESS) childEnv.AI_BOT_TEST_DESKTOP_PAGES_ACCESS = parentEnv.AI_BOT_TEST_DESKTOP_PAGES_ACCESS;
  }
  // The driver record the app hands its own server: without it, no server may use this computer.
  if (parentEnv.AI_BOT_TEST_DESKTOP_CUA_CONNECTION) childEnv.AI_BOT_TEST_DESKTOP_CUA_CONNECTION = parentEnv.AI_BOT_TEST_DESKTOP_CUA_CONNECTION;
  return childEnv;
}

/** The fixture hooks its environment asks for, then the server. */
export function verificationServerArgs(childEnv: NodeJS.ProcessEnv): string[] {
  const hook = (file: string) => ["--import", pathToFileURL(join(ROOT, "server", "testing", file)).href];
  return [
    "--experimental-strip-types",
    ...hook("fixture-lifecycle.mjs"),
    ...(childEnv.AI_BOT_TEST_GMAIL_ORIGIN ? hook("gmail-transport.mjs") : []),
    ...(childEnv.AI_BOT_TEST_GITHUB_ORIGIN ? hook("github-transport.mjs") : []),
    ...(childEnv.AI_BOT_TEST_FAIL_AUDIO_APPEND_ONCE === "1" ? hook("fail-audio-append-once.mjs") : []),
    ...(childEnv.AI_BOT_TEST_DESKTOP_OWNER_TOKEN || childEnv.AI_BOT_TEST_DESKTOP_CUA_CONNECTION ? hook("desktop-parent.mjs") : []),
    ...(process.platform === "win32" && childEnv.AI_BOT_AGENT_BROWSER_PATH?.endsWith(".cjs") ? hook("agent-browser-script.mjs") : []),
    ...(childEnv.AI_BOT_TEST_APPROVAL_CLOCK === "1" ? hook("approval-clock-hooks.mjs") : []),
    ...(childEnv.AI_BOT_TEST_STALL_CLOCK === "1" ? hook("stall-clock-hooks.mjs") : []),
    ...(childEnv.AI_BOT_TEST_RESUME_CLOCK === "1" ? hook("resume-clock-hooks.mjs") : []),
    ...(childEnv.AI_BOT_TEST_MEMORY_GATE === "1" ? hook("memory-gate-hooks.mjs") : []),
    ...(childEnv.AI_BOT_TEST_PI_TRACE ? hook("pi-turn-trace.mjs") : []),
    join(ROOT, "server", "index.ts"),
  ];
}

async function stopVerificationServer(child: ChildProcess): Promise<void> {
  if (child.connected) {
    child.send("aibot-fixture-stop", () => {});
    await waitForExit(child, { graceMs: SHUTDOWN_DEADLINE_MS + 2_000 });
  } else await waitForExit(child, { signal: "SIGTERM" });
}

/** Start one foreground-owned, fake-engine server with no access to user data. */
export async function launchVerificationServer(
  parentEnv: NodeJS.ProcessEnv = process.env,
  signal?: AbortSignal,
  localVm?: { binDir: string; host: string; sshKey: string; staticDir: string },
  browser?: { binaryPath: string; executablePath: string },
  /** A stand-in enterprise layer (the folder shape core loads) and the key
   * it should accept, so a recipe can prove entitled behaviour offline. */
  enterprise?: { dir: string; licenseKey: string },
  room?: Pick<Parameters<typeof startPiFixture>[0], "scripted" | "generateText" | "models" | "generatePlan">,
  /** Optional repository-owned fake providers for multi-engine setup checks. */
  extraProviders: Array<"pi" | "codex" | "cline" | "copilot" | "customAcp" | "opencode" | "kimi" | "grok"> = [],
  /** Programmatic tests only: an owned loopback Boat provider, never a live account. */
  boatFixtureApi?: string,
  /** Programmatic web UI qualification against the fixture's static server. */
  staticDir?: string,
  connectorFixture?: { base: string; publicKey: string; cert: string },
  enterprisePackages?: { directory: string; publicKey: string },
): Promise<VerificationServer> {
  if (connectorFixture && !/^https:\/\/127\.0\.0\.1:[1-9]\d{0,4}\/$/.test(connectorFixture.base))
    throw new ControlAiBotError("Connector verification requires an isolated loopback HTTPS server");
  if (boatFixtureApi) {
    if (!/^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/.test(boatFixtureApi)) {
      throw new ControlAiBotError("Boat verification requires an explicit loopback HTTP provider");
    }
    try { new URL(boatFixtureApi); }
    catch { throw new ControlAiBotError("Boat verification requires a valid loopback port"); }
  }
  if (localVm) {
    const endpoint = new URL(localVm.host);
    if (endpoint.protocol !== "ssh:" || endpoint.hostname !== "127.0.0.1" || endpoint.password) {
      throw new ControlAiBotError("Local VM verification requires an explicit loopback Podman machine");
    }
  }
  // AI_BOT_TEST_PORTS=19975-19999 keeps a recipe's fixture in a range of its own.
  const range = /^(\d+)-(\d+)$/.exec((parentEnv.AI_BOT_TEST_PORTS ?? process.env.AI_BOT_TEST_PORTS)?.trim() ?? "");
  const port = range ? await freePortBlock([0, 1], Number(range[1]), Number(range[2]) - Number(range[1])) : await freePortBlock([0, 1]);
  if (signal?.aborted) throw new ControlAiBotError("verification launch cancelled");
  const url = `http://127.0.0.1:${port}`;

  // their path limit.
  const dataDir = mkdtempSync(join(browser && process.platform !== "win32" ? "/tmp" : tmpdir(), "aibot-verify-data-"));
  const fixtureTemp = join(dataDir, "tmp");
  const fixtureDumpPath = join(dataDir, "fake-claude-dump.json");
  mkdirSync(fixtureTemp, { recursive: true });
  const evidenceDir = join(tmpdir(), "aibot-verification-evidence");
  mkdirSync(evidenceDir, { recursive: true });
  const logPath = join(evidenceDir, `server-${Date.now()}-${process.pid}.log`);
  const models = room?.models?.length ? room.models : ["fixture-model"];
  const piFixture = await startPiFixture({ dataDir, harnessOrigin: url, ownerToken: parentEnv.AI_BOT_TEST_DESKTOP_OWNER_TOKEN,
    scripted: room?.scripted === true, generateText: room?.generateText, generatePlan: room?.generatePlan, models });
  mkdirSync(join(dataDir, ".claude"), { recursive: true });
  writeFileSync(join(dataDir, ".claude", "settings.json"), JSON.stringify({ model: "fixture-model" }));
  const imageApi = parentEnv.AI_BOT_FAKE_IMAGE_API_URL?.trim() ?? "";
  const imageGen = /^http:\/\/127\.0\.0\.1:\d{1,5}\/v1$/.test(imageApi)
    ? { primary: { provider: "custom", model: "fixture-image" }, customUrl: imageApi }
    : undefined;
  writeFileSync(join(dataDir, "config.json"), JSON.stringify({
    ...(boatFixtureApi ? { box: { token: "box_verification_fixture" } } : {}),
    ...(imageGen ? { imageGen } : {}),
    // A setup card's answers would be one more engine call at every new bot, taking replies a test scripts for its turns.
    features: { smartSetupChoices: false },
    newBotDefaults: fixtureBotDefaults("full"),
    defaultModelSelection: { instanceId: "pi-agent", model: models[0] },
    instances: {
      "pi-agent": { driver: "pi-agent", displayName: "Verification Pi", config: { url: piFixture.url, key: "fixture-pi-key", protocol: "openai-completions", models } },
      ...(extraProviders.includes("kimi") ? { kimi: {
        driver: "kimiAgent", displayName: "Verification Kimi",
        config: { cli: fileURLToPath(new URL("../server/testing/fake-acp-cli.ts", import.meta.url)) },
      } } : {}),
      ...(extraProviders.includes("grok") ? { grok: {
        driver: "grokAgent", displayName: "Verification Grok",
        config: { cli: fileURLToPath(new URL("../server/testing/fake-acp-cli.ts", import.meta.url)), fullAuto: true },
      } } : {}),
      ...(extraProviders.includes("codex") ? { codex: {
        driver: "codex", displayName: "Verification Codex", config: { cli: fileURLToPath(new URL("../server/testing/fake-codex-app-server.ts", import.meta.url)) },
        environment: Object.fromEntries(Object.entries(parentEnv).filter(([key, value]) => key.startsWith("FAKE_CODEX_") && value)),
      } } : {}),
      ...(extraProviders.includes("cline") ? { cline: {
        driver: "clineAgent", displayName: "Verification Cline",
        config: { cli: fileURLToPath(new URL("../server/testing/fake-acp-cli.ts", import.meta.url)) },
        environment: { CLINE_PROVIDER: "openai-compatible", CLINE_MODEL: "fixture-model", CLINE_API_KEY: "fixture-only",
          FAKE_ACP_DUMP: join(dataDir, "cline-launch.json") },
      } } : {}),
      ...(extraProviders.includes("copilot") ? { githubCopilot: {
        driver: "copilotAgent", displayName: "Verification Copilot",
        config: { cli: fileURLToPath(new URL("../server/testing/fake-acp-cli.ts", import.meta.url)) },
        environment: { FAKE_ACP_MODELS: "auto,claude-haiku-4.5,gpt-5.6-luna", FAKE_ACP_REJECT_STDIO_MCP: "1",
          FAKE_ACP_DUMP: join(dataDir, "copilot-launch.json") },
      } } : {}),
      // A real OpenCode the recipe downloaded and verified itself; it runs in this fixture's temporary home.
      ...(extraProviders.includes("opencode") && parentEnv.AI_BOT_VERIFY_OPENCODE_CLI ? { opencode: {
        driver: "opencodeGo", displayName: "Verification OpenCode", config: { cli: parentEnv.AI_BOT_VERIFY_OPENCODE_CLI },
      } } : {}),
      ...(extraProviders.includes("customAcp") ? { myAgent: {
        driver: "customAcp", displayName: "Verification custom ACP",
        config: { cli: fileURLToPath(new URL("../server/testing/fake-acp-cli.ts", import.meta.url)) },
        environment: { FAKE_ACP_MODELS: "fixture-fast,fixture-deep", FAKE_ACP_DUMP: join(dataDir, "custom-acp-launch.json") },
      } } : {}),
      claude: {
        driver: "claudeAgent",
        displayName: "Verification fixture",
        cliConnected: true,
        config: { cli: FAKE_CLI },
      },
    },
  }, null, 2));

  const log = openSync(logPath, "a", 0o600);
  const childEnv = verificationServerEnvironment(parentEnv, dataDir, port);
  if (connectorFixture) {
    const { base, publicKey, cert } = connectorFixture;
    childEnv.NODE_EXTRA_CA_CERTS = join(dataDir, "connector-test.pem");
    writeFileSync(childEnv.NODE_EXTRA_CA_CERTS, cert);
    childEnv.AI_BOT_PUBLIC_CONNECTOR_SOURCE = JSON.stringify({ base, publicKey, keyId: "test" });
  }
  if (enterprisePackages) {
    const base = pathToFileURL(join(enterprisePackages.directory, ".") + "/");
    if (base.host) throw new ControlAiBotError("Connector verification requires a local directory");
    childEnv.AI_BOT_ENTERPRISE_CONNECTOR_CONFIG = join(dataDir, "enterprise-fixture.json");
    writeFileSync(childEnv.AI_BOT_ENTERPRISE_CONNECTOR_CONFIG, JSON.stringify({
      base: base.href, publicKey: enterprisePackages.publicKey, keyId: "enterprise-test",
    }));
  }
  // Opt-in live Local VM fixture: keep the temporary home and fake engine,
  // granting only the explicitly selected machine connection and static UI.
  if (localVm) Object.assign(childEnv, {
    AI_BOT_EXTRA_PATH: [localVm.binDir, ...(process.platform === "win32" ? [join(childEnv.SYSTEMROOT || "C:\\Windows", "System32")] : [])].join(delimiter),
    CONTAINER_HOST: localVm.host,
    CONTAINER_SSHKEY: localVm.sshKey,
    AI_BOT_STATIC_DIR: localVm.staticDir,
  });
  if (enterprise) Object.assign(childEnv, { AI_BOT_ENTERPRISE_DIR: enterprise.dir, AI_BOT_LICENSE_KEY: enterprise.licenseKey });
  if (browser) Object.assign(childEnv, {
    AI_BOT_AGENT_BROWSER_PATH: browser.binaryPath,
    AGENT_BROWSER_EXECUTABLE_PATH: browser.executablePath,
  });
  if (boatFixtureApi) childEnv.AI_BOT_BOAT_API = boatFixtureApi;
  if (staticDir) childEnv.AI_BOT_STATIC_DIR = staticDir;
  const args = verificationServerArgs(childEnv);
  if (room?.scripted && staticDir && parentEnv.AI_BOT_TEST_INTELLIGENT_UI === "1") {
    if (room.generatePlan) childEnv.AI_BOT_TEST_UI_GENERATION = "1";
    args.splice(-1, 0, "--import", new URL("../docs/requirements/shared/rel029-intelligent-ui/prototype/desktop-server.ts", import.meta.url).href);
  }
  const child = spawn(process.execPath, args, {
    cwd: ROOT,
    env: childEnv,
    stdio: ["ignore", log, log, "ipc"],
  });
  closeSync(log);

  // A CI runner's temporary folder goes with the runner, so a failed start carries the end of the server's log.
  const logTail = () => {
    try {
      return `\n${readFileSync(logPath, "utf8").slice(-2_000)}`;
    } catch {
      return "";
    }
  };
  const deadline = Date.now() + hostTimeout(20_000);
  try {
    for (;;) {
      if (signal?.aborted) throw new ControlAiBotError("verification launch cancelled");
      if (child.exitCode !== null || child.signalCode !== null) {
        throw new Error(`verification server exited before it was ready; see ${logPath}${logTail()}`);
      }
      try {
        if (await fixtureReady(url, child.pid, signal)) break;
      } catch {
      }
      if (Date.now() >= deadline) throw new Error(`verification server did not become ready; see ${logPath}${logTail()}`);
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
  } catch (error) {
    await stopVerificationServer(child);
    await piFixture.close();
    await removeTempDir(dataDir);
    throw error;
  }

  // Pinned: the random starter name shares a pool with names e2e suites plan.
  try {
    // First-run filesystem work can exceed a second on Windows.
    const timeout = AbortSignal.timeout(Math.max(1, deadline - Date.now()));
    const ownerToken = parentEnv.AI_BOT_TEST_DESKTOP_OWNER_TOKEN;
    const headers: Record<string, string> = { origin: url };
    if (ownerToken) Object.assign(headers, { "x-ai-bot-desktop-owner": ownerToken, "sec-fetch-site": "same-origin", "sec-fetch-mode": "cors", "sec-fetch-dest": "empty" });
    const list = await fetch(`${url}/api/bots`, {
      headers,
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    const body = list.ok ? await list.json() as { bots?: Array<{ id: string }> } : null;
    const seeded = body?.bots;
    if (!Array.isArray(seeded) || seeded.length !== 1) {
      throw new Error(`verification fixture did not seed exactly one starter bot; see ${logPath}`);
    }
    const renameTimeout = AbortSignal.timeout(Math.max(1, deadline - Date.now()));
    const rename = await fetch(`${url}/api/bots/${seeded[0].id}/profile`, {
      method: "PATCH",
      headers: { ...headers, "content-type": "application/json" },
      body: JSON.stringify({ name: FIXTURE_STARTER_BOT_NAME }),
      signal: signal ? AbortSignal.any([signal, renameTimeout]) : renameTimeout,
    });
    if (!rename.ok) throw new Error(`verification starter rename failed (${rename.status}); see ${logPath}`);
    const permissions = await fetch(`${url}/api/bots/${seeded[0].id}`, {
      method: "PATCH", headers: { ...headers, "content-type": "application/json" },
      body: JSON.stringify({ approvalMode: "full" }),
      signal: signal ? AbortSignal.any([signal, renameTimeout]) : renameTimeout,
    });
    if (!permissions.ok) throw new Error(`verification starter permission setup failed (${permissions.status}); see ${logPath}`);
  } catch (error) {
    await stopVerificationServer(child);
    await piFixture.close();
    await removeTempDir(dataDir);
    throw error;
  }

  let closed = false;
  return {
    info: { url, pid: child.pid!, dataDir, logPath },
    fixtureDumpPath,
    turnTracePath: childEnv.AI_BOT_TEST_PI_TRACE!,
    turnPromptsPath: childEnv.AI_BOT_TEST_PI_PROMPTS!,
    child,
    async close() {
      if (closed) return;
      closed = true;
      await stopVerificationServer(child);
      await piFixture.close();
      await removeTempDir(dataDir);
    },
  };
}

export function controlResultSucceeded(command: string, result: unknown): boolean {
  if (command === "doctor") return (result as { ok?: unknown })?.ok === true;
  if (command === "wait") return (result as { status?: unknown })?.status === "settled";
  if (command === "ui" || command === "run" || command === "team") return (result as { ok?: unknown })?.ok !== false;
  return true;
}

/** pnpm swallows Ctrl-C; a launcher that owns processes must get the signal itself. */
function requireForegroundTerminal(command: string): void {
  if (process.env.npm_lifecycle_event === "control:ai-bot") {
    throw new ControlAiBotError(
      `${command} must own the terminal directly so Ctrl-C can clean up its children`,
      `run \`node --experimental-strip-types scripts/control-ai-bot.ts ${command}\``,
    );
  }
}

async function main() {
  const command = process.argv[2] ?? "help";
  if (command === "ui" && process.argv[3] === "launch") {
    requireForegroundTerminal("ui launch");
    await launchUi(process.argv.slice(4));
    return;
  }
  if (command === "launch") {
    requireForegroundTerminal("launch");
    const startup = new AbortController();
    const cancelStartup = () => startup.abort();
    process.once("SIGINT", cancelStartup);
    process.once("SIGTERM", cancelStartup);
    let session: VerificationServer;
    try {
      session = await launchVerificationServer(process.env, startup.signal);
    } finally {
      process.removeListener("SIGINT", cancelStartup);
      process.removeListener("SIGTERM", cancelStartup);
    }
    process.stdout.write(`${JSON.stringify({ ok: true, ...session.info }, null, 2)}\n`);
    await new Promise<void>((resolve) => {
      let stopping = false;
      const stop = () => {
        if (stopping) return;
        stopping = true;
        void session.close().finally(resolve);
      };
      process.once("SIGINT", stop);
      process.once("SIGTERM", stop);
      session.child.once("close", () => {
        if (!stopping) {
          stopping = true;
          process.exitCode = 1;
          process.stderr.write(`${JSON.stringify({
            ok: false,
            error: `verification server exited unexpectedly; see ${session.info.logPath}`,
          }, null, 2)}\n`);
          void removeTempDir(session.info.dataDir).finally(resolve);
        }
      });
    });
    return;
  }
  const result = await runControlAiBot(process.argv.slice(2));
  process.stdout.write(typeof result === "string" ? `${result}\n` : `${JSON.stringify(result, null, 2)}\n`);
  if (!controlResultSucceeded(command, result)) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    const failure = error instanceof HeadlessError
      ? { ok: false, error: error.message, ...(error.hint ? { hint: error.hint } : {}) }
      : { ok: false, error: error instanceof Error ? error.message : String(error) };
    process.stderr.write(`${JSON.stringify(failure, null, 2)}\n`);
    process.exitCode = 1;
  });
}
