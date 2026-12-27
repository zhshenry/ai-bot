import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { redactSecretsInText } from "../../../shared/redact.ts";
import type { TextGenerationUsage } from "../../../server/contracts.ts";
import { removeTempDir } from "../../../server/testing/cleanup.ts";
import { pilot, remaining } from "./cases.ts";
import { prompt } from "./prompt.ts";
import { score } from "./score.ts";

async function main() {
  if (process.env.AI_BOT_EVAL_LIVE !== "1") {
    console.log("REL029 skipped. Live calls require AI_BOT_EVAL_LIVE=1.");
    return;
  }
  const [phase, name, ...ids] = process.argv.slice(2);
  if (!["pilot", "remaining", "control"].includes(phase) || !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(name ?? "")) {
    throw new Error("Expected pilot|remaining|control and a run name");
  }
  const subset = [...pilot, ...remaining].filter(c => ids.includes(c.id));
  if (phase === "control" ? !ids.length || subset.length !== ids.length : ids.length > 0) {
    throw new Error("Only control takes an explicit list of unique generation case IDs");
  }
  const batch = phase === "pilot" ? pilot : phase === "remaining" ? remaining : subset;
  const out = join(fileURLToPath(new URL("../../../.aibot-scratch/verify-evidence/evals/intelligent-ui/", import.meta.url)), name);
  const temp = mkdtempSync(join(tmpdir(), "aibot-rel029-"));
  process.env.AI_BOT_DATA_DIR = temp;
  try {
    const { loadLiveInstance } = await import("../live/run-live.ts");
    const { resolveLiveEnvironment } = await import("../live/live-server.ts");
    const { PiAgentDriver } = await import("../../../server/drivers/pi-agent.ts");
    const live = loadLiveInstance(process.env);
    if (live.driver !== PiAgentDriver.driverKind) throw new Error("This evaluation requires pi-agent");
    const config = PiAgentDriver.decodeConfig(live.config);
    if (!config.models.includes(live.model) || config.discoverModels) throw new Error("Pin the model before starting");
    const env = resolveLiveEnvironment(live, process.env);
    if (!config.apiKeyEnv || !env[config.apiKeyEnv]) throw new Error("The model connection needs its configured environment variable");
    const frozen: Record<string, string> = {};
    for (const file of ["cases.ts", "prompt.ts", "score.ts", "run.ts"]) {
      frozen[file] = createHash("sha256").update(readFileSync(new URL(file, import.meta.url))).digest("hex");
    }
    const manifest = JSON.stringify({
      driver: live.driver, model: live.model, protocol: config.protocol, maxTokens: config.maxTokens, frozen,
      control: phase === "control" ? ids : undefined,
    }, null, 2);
    mkdirSync(out, { recursive: true });
    const snapshot = join(out, "manifest.json");
    if (!existsSync(snapshot) && phase !== "remaining") writeFileSync(snapshot, manifest, { flag: "wx" });
    if (readFileSync(snapshot, "utf8") !== manifest) throw new Error("Evaluation changed. Start a separate run.");
    const resultFile = (id: string) => join(out, id + ".json");
    if (phase === "remaining" && pilot.some(c => !existsSync(resultFile(c.id)))) throw new Error("Finish pilot first");
    const instance = await PiAgentDriver.create({
      instanceId: live.instanceId, displayName: live.displayName, enabled: true, environment: env, config,
    });
    try {
      if (!instance.generateText) throw new Error("No text generator");
      for (const item of batch) {
        const file = resultFile(item.id);
        if (existsSync(file)) continue;
        const start = Date.now();
        const responses: number[] = [];
        let usage: TextGenerationUsage | undefined;
        const timeoutMs = 90000;
        const signal = AbortSignal.timeout(timeoutMs);
        let answer = "", error: string | undefined;
        try {
          const text = await instance.generateText(prompt(item), {
            model: live.model, timeoutMs, signal,
            checkModel(id) { if (id !== live.model) throw new Error("model mismatch"); },
            onUsage(value) { usage = value; }, onResponse(status) { responses.push(status); },
          });
          answer = redactSecretsInText(text);
          if (!answer.trim()) error = "empty";
        } catch {
          error = signal.aborted ? "timeout" : "request failed";
        }
        const result = {
          id: item.id, expected: item.expectUi, start: new Date(start).toISOString(), ms: Date.now() - start,
          responses, usage, error, score: score(item, answer),
        };
        writeFileSync(file, JSON.stringify({ ...result, answer }, null, 2) + "\n", { flag: "wx" });
        console.log(JSON.stringify(result));
        if (error && (!responses.length || responses.some(status => status >= 400))) throw new Error("Stopped after transport or service error");
      }
    } finally { await instance.dispose(); }
  } finally { await removeTempDir(temp); }
}
await main();
