// A real fake-engine server in a temporary home that can be stopped and started again on the same data and port, so a
// test can prove what survives a restart. Same environment as control-ai-bot's launch: no user data, no developer CLIs.
import { spawn, type ChildProcess } from "node:child_process";
import { closeSync, mkdirSync, mkdtempSync, openSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { verificationServerArgs, verificationServerEnvironment } from "../../scripts/control-ai-bot.ts";
import { fixtureBotDefaults, fixtureReady } from "../../scripts/testing/fixture-profile.ts";
import { startPiFixture } from "../../scripts/testing/pi-fixture.ts";
import { removeTempDir, waitForExit } from "./cleanup.ts";
import { freePortBlock } from "./ports.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

export interface RestartableServer {
  url: string;
  port: number;
  dataDir: string;
  logPath: string;
  /** The scripted engine's plan file (`room-plan.json`), present when launched with `scripted`. */
  planPath: string;
  /** The webhook receiver's base URL. */
  hooksUrl: string;
  stop(): Promise<void>;
  start(): Promise<void>;
  /** Stop and delete the temporary home. */
  close(): Promise<void>;
}

export async function launchRestartableServer(options: { scripted?: boolean; generateText?: Parameters<typeof startPiFixture>[0]["generateText"]; models?: string[]; dataDirRoot?: string; botMode?: "product" | "ask" | "full" } = {}): Promise<RestartableServer> {
  const port = await freePortBlock([0, 1]);
  // Native browser daemons use UNIX sockets with a limited path length.
  const dataDir = mkdtempSync(join(options.dataDirRoot ?? tmpdir(), "aibot-restartable-"));
  mkdirSync(join(dataDir, "tmp"), { recursive: true });
  const planPath = join(dataDir, "room-plan.json");
  if (options.scripted) writeFileSync(planPath, "{}");
  const url = `http://127.0.0.1:${port}`;
  const models = options.models ?? ["fixture-model"];
  const pi = await startPiFixture({ dataDir, harnessOrigin: url, scripted: options.scripted === true, generateText: options.generateText, models });
  writeFileSync(join(dataDir, "config.json"), JSON.stringify({ language: "en", features: { smartSetup: false }, newBotDefaults: fixtureBotDefaults(options.botMode ?? "full"), defaultModelSelection: { instanceId: "pi-agent", model: models[0] }, instances: {
    "pi-agent": { driver: "pi-agent", displayName: "Verification Pi", config: { url: pi.url, key: "fixture-pi-key", protocol: "openai-completions", models } }, claude: {
    driver: "claudeAgent", displayName: "Verification fixture", config: { cli: join(ROOT, "server", "testing", "fake-claude-cli.ts") },
    ...(options.scripted ? { environment: { FAKE_CLAUDE_ROOM_PLAN: planPath } } : {}),
  } } }, null, 2));
  // Kept after close, for a failed run's evidence.
  const evidenceDir = join(tmpdir(), "aibot-verification-evidence");
  mkdirSync(evidenceDir, { recursive: true });
  const logPath = join(evidenceDir, `restartable-${Date.now()}-${process.pid}.log`);
  let child: ChildProcess | undefined;

  const start = async () => {
    const env = verificationServerEnvironment(process.env, dataDir, port);
    const log = openSync(logPath, "a", 0o600);
    child = spawn(process.execPath, verificationServerArgs(env), { cwd: ROOT, env, stdio: ["ignore", log, log] });
    closeSync(log);
    const deadline = Date.now() + 30_000;
    for (;;) {
      if (child.exitCode !== null || child.signalCode !== null) throw new Error(`the server exited before it was ready; see ${logPath}`);
      try {
        if (await fixtureReady(url, child.pid)) return;
      } catch { /* not listening yet */ }
      if (Date.now() > deadline) throw new Error(`the server did not become ready; see ${logPath}`);
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
  };
  const stop = async () => {
    await waitForExit(child, { signal: "SIGTERM", graceMs: 15_000 });
    child = undefined;
  };
  try { await start(); }
  catch (error) { await stop(); await pi.close(); await removeTempDir(dataDir); throw error; }
  return {
    url, port, dataDir, logPath, planPath, hooksUrl: `http://127.0.0.1:${port + 1}`,
    start, stop,
    close: async () => { await stop(); await pi.close(); await removeTempDir(dataDir); },
  };
}
