import { spawn } from "node:child_process";
import { closeSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

import { launchVerificationServer, runControlAiBot, verificationServerArgs, verificationServerEnvironment } from "../scripts/control-ai-bot.ts";
import { waitForExit } from "./testing/cleanup.ts";

it("keeps a streamed Pi partial reply in the transcript across graceful shutdown and restart", async () => {
  const fixture = await launchVerificationServer({}, undefined, undefined, undefined, undefined, { scripted: true });
  const { dataDir, url, logPath } = fixture.info;
  const port = Number(new URL(url).port);
  let server = fixture.child;
  const start = async () => {
    const env = verificationServerEnvironment({}, dataDir, port);
    const log = openSync(logPath, "a", 0o600);
    // Windows child.kill("SIGTERM") terminates immediately without running Node's signal handlers.
    const bootstrap = `process.on('message', message => { if (message === 'stop') process.emit('SIGTERM'); });
      await import(${JSON.stringify(new URL("./index.ts", import.meta.url).href)});`;
    server = spawn(process.execPath, [...verificationServerArgs(env).slice(0, -1), "--input-type=module", "-e", bootstrap], {
      cwd: fileURLToPath(new URL("..", import.meta.url)), env, stdio: ["ignore", log, log, "ipc"],
    });
    closeSync(log);
    await expect.poll(async () => {
      try { return (await fetch(`${url}/api/health`)).ok; } catch { return false; }
    }, { timeout: 30_000 }).toBe(true);
  };
  const stop = async () => {
    if (server.connected) {
      server.send("stop");
      await waitForExit(server, { graceMs: 10_000 });
    } else {
      await waitForExit(server, { signal: "SIGTERM" });
    }
  };
  const cli = (...args: string[]) => runControlAiBot([...args, "--url", url]) as Promise<any>;
  try {
    await stop();
    await start();

    const { bot } = await cli("new-bot", "--name", "Shutdown probe");
    const config = await fetch(`${url}/api/bots/${bot.id}`, { method: "PATCH", headers: { "content-type": "application/json", origin: url }, body: JSON.stringify({ toolScope: { allow: [] } }) });
    expect(config.ok).toBe(true);
    writeFileSync(join(dataDir, "room-plan.json"), JSON.stringify({
      [bot.id]: { progress: "First paragraph of the answer.\n\nUnfinished draft", gateFile: join(dataDir, "never-release") },
    }));
    await cli("send", "--bot", bot.id, "--task", bot.activeTaskId, "--text", "hello");
    await expect.poll(() => {
      try {
        return readFileSync(join(dataDir, "events", `${bot.activeTaskId}.ndjson`), "utf8")
          .includes('"delta":"First paragraph of the answer.\\n\\n"');
      } catch { return false; }
    }, { timeout: 15_000 }).toBe(true);

    await stop();
    expect(server.exitCode).toBe(0);
    const db = new DatabaseSync(join(dataDir, "messages.db"), { readOnly: true });
    try {
      expect(db.prepare("SELECT text FROM messages WHERE thread_id = ? AND role = 'bot' AND kind = 'text' AND text LIKE ?")
        .all(bot.activeTaskId, "First paragraph%").map(row => String(row.text).trim())).toEqual(["First paragraph of the answer."]);
    } finally { db.close(); }

    await start();
    const transcript = await cli("messages", "--bot", bot.id, "--task", bot.activeTaskId, "--limit", "20");
    expect(JSON.stringify(transcript)).not.toContain("Unfinished draft");
    expect(JSON.stringify(transcript)).toContain("First paragraph of the answer.");
  } finally {
    await stop();
    await fixture.close();
  }
}, 90_000);
