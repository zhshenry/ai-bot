import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { removeTempDir } from "./testing/cleanup.ts";
import { afterEach, expect, it } from "vitest";

import { launchVerificationServer, runControlAiBot, type VerificationServer } from "../scripts/control-ai-bot.ts";
import { hostTimeout } from "./testing/host-timeout.ts";

const STALLED = "error: no activity for 20 minutes — the turn was stopped";

let fixture: VerificationServer | undefined;
let gates: string | undefined;
afterEach(async () => {
  await fixture?.close();
  fixture = undefined;
  if (gates) await removeTempDir(gates);
  gates = undefined;
});

it("stops a silent turn but spares one whose tool is still running", async () => {
  gates = mkdtempSync(join(tmpdir(), "aibot-stall-"));
  const gate = join(gates, "tool.gate");
  fixture = await launchVerificationServer({ AI_BOT_TEST_STALL_CLOCK: "1", FAKE_CLAUDE_MODE: "slow", FAKE_CLAUDE_SLOW_FINISH_GATE: gate },
    undefined, undefined, undefined, undefined, { scripted: true });
  const { url, dataDir } = fixture.info;
  const cli = (...args: string[]) => runControlAiBot([...args, "--url", url]) as Promise<any>;
  const quietReady = join(dataDir, "quiet-ready"), quietGate = join(dataDir, "quiet-gate");
  const { bot: quiet } = await cli("new-bot", "--name", "Quiet");
  const { bot: busy } = await cli("new-bot", "--name", "Busy");
  writeFileSync(join(dataDir, "room-plan.json"), JSON.stringify({
    [quiet.id]: { gateFile: quietGate, readyFile: quietReady, reply: "late" },
    [busy.id]: { steps: [{ tool: "run_cli", arguments: { application: "claude", task: "Run the synthetic held operation" } }], reply: "done" },
  }));
  await cli("send", "--bot", quiet.id, "--task", quiet.activeTaskId, "--text", "hello");
  await cli("send", "--bot", busy.id, "--task", busy.activeTaskId, "--text", "run the suite");
  const read = (path: string) => {
    try { return readFileSync(path, "utf8"); } catch { return ""; }
  };
  await expect.poll(() => read(quietReady), { timeout: hostTimeout(30_000) }).toBeTruthy();
  await expect.poll(() => read(join(dataDir, "events", `${busy.activeTaskId}.ndjson`)).includes('"title":"run_cli"'),
    { timeout: hostTimeout(30_000) }).toBe(true);
  const transcript = async (bot: { id: string; activeTaskId: string }) =>
    JSON.stringify(await cli("messages", "--bot", bot.id, "--task", bot.activeTaskId, "--limit", "50"));

  writeFileSync(join(dataDir, "stall-turns"), "");
  await expect.poll(() => transcript(quiet), { timeout: hostTimeout(15_000) }).toContain(STALLED);
  // The sweep that stopped the quiet turn looked at every watched turn.
  expect(await transcript(busy)).not.toMatch(/No activity for \d+ minutes/i);

  rmSync(join(dataDir, "stall-turns"));
  writeFileSync(gate, "open");
  await expect.poll(() => transcript(busy), { timeout: hostTimeout(15_000) }).toContain('"text":"done"');
  expect(await transcript(busy)).not.toMatch(/No activity for \d+ minutes/i);
}, hostTimeout(90_000));
