import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { redactSecretsInText } from "../../../shared/redact.ts";
import type { TextGenerationUsage } from "../../../server/contracts.ts";
import { removeTempDir } from "../../../server/testing/cleanup.ts";
import { heldOut as original } from "./cases.ts";
import { bindingCases } from "./binding-cases.ts";
import { requestText } from "./p0b-prompt.ts";

async function main() {
  if (process.env.AI_BOT_EVAL_LIVE !== "1") return console.log("REL029 skipped. Live calls require AI_BOT_EVAL_LIVE=1.");
  const [name, suite, ...extra] = process.argv.slice(2);
  if (!/^p0b-[a-z0-9_-]{1,54}$/.test(name ?? "") || (suite !== undefined && suite !== "binding") || extra.length)
    throw Error("Expected a P0b run name and optional binding suite");
  const heldOut = suite === "binding" ? bindingCases : original;
  const dir = fileURLToPath(new URL("../../../.aibot-scratch/verify-evidence/evals/intelligent-ui/", import.meta.url));
  const out = join(dir, name);
  mkdirSync(out, {recursive:true});
  const temp = mkdtempSync(join(dir, "isolated-"));
  process.env.AI_BOT_DATA_DIR = temp;
  try {
    const {loadLiveInstance} = await import("../live/run-live.ts");
    const {resolveLiveEnvironment} = await import("../live/live-server.ts");
    const {PiAgentDriver} = await import("../../../server/drivers/pi-agent.ts");
    const live = loadLiveInstance(process.env);
    const environment = resolveLiveEnvironment(live, process.env);
    const config = PiAgentDriver.decodeConfig(live.config);
    const model = live.model;
    if (live.driver !== PiAgentDriver.driverKind || !config.models.includes(model) || config.discoverModels ||
      !config.apiKeyEnv || !environment[config.apiKeyEnv]) throw Error("Requires a pinned pi-agent test instance");
    const timeoutMs = 90000;
    const hashes = Object.fromEntries(["cases.ts","binding-cases.ts","prompt.ts","p0b-prompt.ts","holdout.ts"].map(path =>
      [path,createHash("sha256").update(readFileSync(new URL(path,import.meta.url))).digest("hex")]));
    const manifest = JSON.stringify({driver:live.driver,model,protocol:config.protocol,maxTokens:config.maxTokens,
      timeoutMs, tools:[], attempts:heldOut.length, hashes, cases:heldOut.map(c=>c.id)},null,2);
    const file = join(out,"manifest.json");
    if (!existsSync(file)) writeFileSync(file,manifest,{flag:"wx"});
    if (readFileSync(file,"utf8") !== manifest) throw Error("Frozen evaluation changed");
    const instance = await PiAgentDriver.create({instanceId:live.instanceId,displayName:live.displayName,enabled:true,environment,config});
    try {
      if (!instance.generateText) throw Error("Text generation unavailable");
      for (const t of heldOut) {
        const path = join(out,t.id+".json");
        if (existsSync(path)) continue;
        const start = Date.now();
        const signal = AbortSignal.timeout(timeoutMs);
        const responses: number[] = [];
        let usage: TextGenerationUsage | undefined, error: string | undefined, answer = "";
        writeFileSync(join(out,t.id+".started"),new Date(start).toISOString(),{flag:"wx"});
        try {
          answer = redactSecretsInText(await instance.generateText(requestText(t.question,t.ref),{
            signal, model, timeoutMs, checkModel(id) { if (id !== model) throw Error("Model mismatch"); },
            onUsage(v) { usage=v; }, onResponse(s) { responses.push(s); },
          }));
          if (!answer.trim()) error="empty";
        } catch { error=signal.aborted ? "timeout" : "request failed"; }
        const result = {id:t.id, start:new Date(start).toISOString(), ms:Date.now()-start, responses, usage, error};
        writeFileSync(path,JSON.stringify({...result,question:t.question,expected:t.expectUi,check:t.check,answer},null,2),{flag:"wx"});
        console.log(JSON.stringify(result));
        if (error==="request failed") throw Error("Stopped after transport or service error");
      }
    } finally { await instance.dispose(); }
  } finally { await removeTempDir(temp); }
}
await main();
