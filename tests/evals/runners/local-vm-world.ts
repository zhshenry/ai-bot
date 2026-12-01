import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { removeTempDir, waitForExit } from "../../../server/testing/cleanup.ts";
import { freePortBlock } from "../../../server/testing/ports.ts";
import { catalogServer } from "../../../server/testing/cua-driver-tools.ts";
import { startPiFixture } from "../../../scripts/testing/pi-fixture.ts";
import { verificationServerArgs, verificationServerEnvironment } from "../../../scripts/control-ai-bot.ts";
import type { Scenario, Step } from "../types.ts";
import { buildScriptedPlan } from "../providers/mock/scripted-plan.ts";
import { BaseWorld, type WorldContext } from "./base-world.ts";
import { waitUntil } from "./api.ts";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));

/** The Local VM world: the real server with the container boundary replaced
 * by the in-repo VM fixture (no Podman, no network), exactly the proven
 * group-local-vm recipe. This is the only world where the lazy computer
 * claim seam can be driven end to end. */
export class LocalVmWorld extends BaseWorld {
  private child: ChildProcess | undefined;
  private fixtureHome = "";
  private stateFile = "";
  private dumpFile = "";
  private catalogDir = "";
  private piFixture: Awaited<ReturnType<typeof startPiFixture>> | undefined;
  private planPath = "";
  private stderr = "";
  private computers = new Map<string, { url: string; token: string }>();

  override async boot(scenario: Scenario): Promise<void> {
    this.fixtureHome = mkdtempSync(join(tmpdir(), "aibot-evals-vm-"));
    this.stateFile = join(this.fixtureHome, "vm.json");
    const data = join(this.fixtureHome, "data");
    this.dumpFile = join(data, "pi-turn.json");
    const ui = join(this.fixtureHome, "static");
    this.planPath = join(data, "room-plan.json");
    mkdirSync(join(ui, "assets"), { recursive: true });
    writeFileSync(join(ui, "index.html"), "<title>evals</title>");
    writeFileSync(join(ui, "assets", "eval.css"), "body{}");
    mkdirSync(data, { recursive: true });
    this.vmState({});
    const port = await freePortBlock([0, 1]);
    const base = "http://127.0.0.1:" + port;
    this.piFixture = await startPiFixture({ dataDir: data, harnessOrigin: base, scripted: true });
    const catalog = catalogServer(["screenshot", "click"]);
    this.catalogDir = catalog.dir;
    const [program] = catalog.server.args;
    writeFileSync(program, `Object.assign(process.env, ${JSON.stringify(catalog.server.env)});\n${readFileSync(program, "utf8")}`);
    writeFileSync(join(data, "config.json"), JSON.stringify({
      instances: {
        "pi-agent": {
          driver: "pi-agent",
          config: { url: this.piFixture.url, key: "fixture-only", protocol: "openai-completions", models: ["fixture-model"] },
        },
      },
    }));
    const hooks = pathToFileURL(join(ROOT, "server", "testing", "group-local-vm-hooks.mjs")).href;
    const env: NodeJS.ProcessEnv = {
      ...verificationServerEnvironment(process.env, data, port),
      AI_BOT_STATIC_DIR: ui,
      AI_BOT_TEST_VM_STATE: this.stateFile,
      AI_BOT_TEST_VM_CATALOG: program,
    };
    mkdirSync(join(data, "tmp"), { recursive: true });
    const child = this.child = spawn(process.execPath, ["--import", hooks, ...verificationServerArgs(env)], {
      cwd: ROOT,
      env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    this.child.stderr?.on("data", (chunk) => (this.stderr += chunk));
    await waitUntil(
      "VM fixture server to come up",
      async () => {
        // exitCode stays null for a child killed by a signal; either way
        // the boot is over and the captured stderr says why
        if (child.exitCode !== null || child.signalCode !== null) {
          const how = child.signalCode !== null ? " (killed by " + child.signalCode + ")" : "";
          throw new Error("server exited" + how + ": " + this.stderr.slice(-2000));
        }
        try {
          return (await fetch(base + "/api/health")).ok;
        } catch {
          return false;
        }
      },
      (up) => up,
      20_000,
    );
    // eval-gates lives under the server's AI_BOT_DATA_DIR so installSkill's
    // <dataRoot>/skills target is the directory index.ts hot-loads user
    // skills from; anywhere else and installed skills never reach the prompt.
    await this.initBase(base, this.planPath + ".evidence.jsonl", join(data, "eval-gates"));
    for (const bot of scenario.bots) {
      const created = await this.api.post("/api/bots", { name: bot.name });
      if (created.status >= 300) throw new Error("bot create failed: " + JSON.stringify(created.body));
      this.bots.set(bot.key, { id: created.body.bot.id, threadId: created.body.bot.threadId });
      const patch: Record<string, unknown> = {};
      if (bot.computer !== undefined) patch.computer = bot.computer;
      if (bot.browser !== undefined) patch.browser = bot.browser;
      if (Object.keys(patch).length > 0) {
        const response = await this.api.patch("/api/bots/" + created.body.bot.id, patch);
        if (response.status >= 300) throw new Error("bot patch failed: " + JSON.stringify(response.body));
      }
    }
    const plan = buildScriptedPlan(scenario, (ref) => this.botId(ref), (gate) => this.gatePath(gate));
    writeFileSync(this.planPath, JSON.stringify(plan));
  }

  private vmState(state: Record<string, unknown>): void {
    writeFileSync(this.stateFile, JSON.stringify(state));
  }

  private async readDump(timeoutMs: number): Promise<any> {
    const dump = await waitUntil(
      "engine dump",
      () => {
        if (!existsSync(this.dumpFile)) return null;
        try {
          return JSON.parse(readFileSync(this.dumpFile, "utf8"));
        } catch {
          return null;
        }
      },
      (value) => value !== null,
      timeoutMs,
    );
    rmSync(this.dumpFile, { force: true });
    return dump;
  }

  protected override async runWorldStep(step: Step, ctx: WorldContext): Promise<string> {
    switch (step.kind) {
      case "setVmState": {
        this.vmState(step.state);
        return "vm state set: " + JSON.stringify(step.state);
      }
      case "consumeDump": {
        await this.readDump(step.timeoutMs ?? 20_000);
        return "engine dump consumed";
      }
      case "captureComputer": {
        const dump = await this.readDump(20_000);
        const computer = dump?.integrations?.localComputer;
        if (!computer?.env?.AI_BOT_CONTROL_URL) throw new Error("no computer mount in the Pi turn");
        this.computers.set(step.bot, { url: computer.env.AI_BOT_CONTROL_URL, token: computer.env.AI_BOT_CONTROL_TOKEN });
        return "computer gate captured for " + step.bot;
      }
      case "pollComputerGate": {
        const computer = this.computers.get(step.bot);
        if (computer === undefined) throw new Error("no captured computer for " + step.bot);
        const response = await fetch(computer.url, { headers: { authorization: "Bearer " + computer.token } });
        const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
        ctx.observations[step.saveAs] = { httpStatus: response.status, ...body };
        return "gate answered " + response.status + ": " + JSON.stringify(body);
      }
      default:
        throw new Error("step " + step.kind + " is not available in the localVm world");
    }
  }

  override async close(): Promise<void> {
    try {
      this.vmState({});
    } catch {
    }
    if (this.child !== undefined) await waitForExit(this.child, { signal: "SIGTERM" });
    await this.piFixture?.close();
    if (this.catalogDir) await removeTempDir(this.catalogDir);
    await removeTempDir(this.fixtureHome);
  }
}
