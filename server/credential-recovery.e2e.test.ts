import { spawn, type ChildProcess } from "node:child_process";
import { closeSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { launchVerificationServer, runControlAiBot, verificationServerArgs, verificationServerEnvironment } from "../scripts/control-ai-bot.ts";
import { workspaceCredentials } from "./credential-store.ts";
import { waitForExit } from "./testing/cleanup.ts";

it("saves desktop API credentials, previews and imports an encrypted bundle through the CLI, restarts and rolls back", async () => {
  const fixture = await launchVerificationServer();
  const { url, dataDir, logPath } = fixture.info;
  let restarted: ChildProcess | undefined;
  const api = async (path: string, body?: unknown, method = "POST") => {
    const response = await fetch(`${url}${path}`, { method: body === undefined ? "GET" : method,
      headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(15_000) });
    return { status: response.status, body: await response.json() as Record<string, unknown> };
  };
  const restart = async () => {
    await waitForExit(restarted ?? fixture.child, { signal: "SIGTERM" });
    const env = verificationServerEnvironment(process.env, dataDir, Number(new URL(url).port));
    const log = openSync(logPath, "a", 0o600);
    restarted = spawn(process.execPath, verificationServerArgs(env), { cwd: process.cwd(), env, stdio: ["ignore", log, log], windowsHide: true });
    closeSync(log);
    await expect.poll(async () => {
      try { return (await api("/api/config")).status; } catch { return 0; }
    }, { timeout: 30_000, interval: 200 }).toBe(200);
  };
  try {
    const saved = await api("/api/config?secretStorage=external", { xai: { key: "fixture-first-xai-key" }, opencodeGo: { providerKeys: { VENICE_API_KEY: "fixture-venice-key" } } }, "PUT");
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    const disk = readFileSync(join(dataDir, "config.json"), "utf8");
    expect(disk).not.toContain("fixture-first-xai-key"); expect(disk).not.toContain("fixture-venice-key");
    expect(JSON.stringify((await api("/api/config")).body)).not.toContain("fixture-first-xai-key");
    const passwordFile = join(dataDir, "fixture-password.txt"), out = join(dataDir, "fixture.ombcreds");
    writeFileSync(passwordFile, "fixture-recovery-password\n", { mode: 0o600 });
    const cli = (args: string[]) => runControlAiBot(["credentials", ...args, "--url", url], { env: {} });
    expect(await cli(["export", "--out", out, "--password-file", passwordFile])).toMatchObject({ ok: true, file: out });
    expect(readFileSync(out).includes(Buffer.from("fixture-first-xai-key"))).toBe(false);
    expect(await cli(["preview", "--in", out, "--password-file", passwordFile])).toMatchObject({ providers: expect.arrayContaining(["xai", "opencodeGo"]), restartRequired: true });
    expect((await api("/api/credentials/import", { password: "fixture-recovery-password", backup: readFileSync(out).toString("base64") })).status).toBe(409);
    expect((await api("/api/config", { xai: { key: "fixture-second-xai-key" } }, "PUT")).status).toBe(200);
    expect(await cli(["import", "--in", out, "--password-file", passwordFile, "--replace"])).toMatchObject({ ok: true, restartRequired: true });
    expect((await api("/api/config")).status).toBe(503);
    await restart();
    const imported = JSON.parse(readFileSync(join(dataDir, "config.json"), "utf8"));
    expect(workspaceCredentials(dataDir).resolveProviders(imported).xai.key).toBe("fixture-first-xai-key");
    expect(await cli(["rollback"])).toMatchObject({ ok: true, restartRequired: true });
    await restart();
    const rolledBack = JSON.parse(readFileSync(join(dataDir, "config.json"), "utf8"));
    expect(workspaceCredentials(dataDir).resolveProviders(rolledBack).xai.key).toBe("fixture-second-xai-key");
  } finally {
    if (restarted) await waitForExit(restarted, { signal: "SIGTERM" });
    await fixture.close();
  }
}, 120_000);
