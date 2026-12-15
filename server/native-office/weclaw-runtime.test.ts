import { spawn, type ChildProcess } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join, resolve } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { removeTempDir, waitForExit } from "../testing/cleanup.ts";
import { listenForFetch } from "../testing/http-listen.ts";
import { officeEnvironment } from "./cli.ts";
import { weclawRuntime } from "./weclaw-runtime.ts";
import { chooseGatewayListener, listGatewayListeners } from "./weclaw-gateway.ts";
import { WeclawEvents } from "./weclaw-events.ts";

describe.skipIf(process.platform !== "win32")("WeClaw runtime discovery with owned Windows processes", () => {
  let directory: string, engine: string, gateway: string, cli: string, script: string;
  const children: ChildProcess[] = [];
  beforeAll(() => {
    const base = resolve(".aibot-scratch/verify-tools");
    mkdirSync(base, { recursive: true }); directory = mkdtempSync(join(base, "weclaw-runtime-"));
    const bundled = join(directory, "resources/bundled/opencode"); mkdirSync(bundled, { recursive: true });
    engine = join(bundled, "weclaw-opencode.exe"); cli = join(bundled, "weclaw-cli.exe"); script = join(directory, "fixture.cjs");
    gateway = join(directory, "WeClaw Desktop.exe");
    copyFileSync(process.execPath, engine); copyFileSync(process.execPath, gateway); writeFileSync(cli, "owned fixture; never execute");
    writeFileSync(script, `const http = require('node:http');
const { spawn } = require('node:child_process');
const value = flag => process.argv[process.argv.indexOf(flag) + 1];
let child;
const server = http.createServer((req, res) => {
  if (req.url === '/event') { res.writeHead(200, { 'content-type': 'text/event-stream' }); res.write(': fixture\\n\\n'); return; }
  res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(req.url === '/status' ? { ses_fixture: { type: process.env.FIXTURE_STATUS } } : { fixture: 'weclaw-runtime' }));
});
const listen = () => server.listen(Number(value('--listen-port')), value('--host'), () => process.stdout.write('ready\\n'));
if (process.argv.includes('--child-engine')) {
  child = spawn(value('--child-engine'), [__filename, 'serve', '--port', value('--engine-port'), '--listen-port', value('--engine-port'), '--host', '::1'], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  child.once('error', error => { process.stderr.write(String(error)); process.exit(1); });
  child.stdout.once('data', listen);
} else listen();
process.stdin.resume();
process.stdin.on('end', async () => {
  server.closeAllConnections();
  await Promise.all([new Promise(resolve => server.close(resolve)), child ? new Promise(resolve => { child.once('close', resolve); child.kill(); }) : Promise.resolve()]);
  process.exit(0);
});
`);
    vi.stubEnv("AI_BOT_TEST_OFFICE_ORIGIN", "");
    vi.stubEnv("PSModulePath", join(directory, "unsupported-host-modules"));
  });
  afterEach(async () => { await Promise.all(children.splice(0).map(child => { child.stdin?.end(); return waitForExit(child); })); });
  afterAll(async () => { vi.unstubAllEnvs(); if (directory) await removeTempDir(directory); });

  async function start({ host = "127.0.0.1", executable = engine, equals = false, wrongPort = false, port: selectedPort = 0, status = "idle", withEngine = false } = {}) {
    const reservation = createServer();
    if (selectedPort) await new Promise<void>((resolve, reject) => { reservation.once("error", reject); reservation.listen(selectedPort, host, resolve); });
    else await listenForFetch(reservation, host);
    const address = reservation.address();
    if (!address || typeof address === "string") throw new Error("Missing owned fixture port");
    const port = address.port;
    await new Promise<void>((resolve, reject) => reservation.close(error => error ? reject(error) : resolve()));
    let enginePort = 0;
    if (withEngine) {
      const engineSocket = createServer(); await listenForFetch(engineSocket, "::1");
      enginePort = (engineSocket.address() as { port: number }).port;
      await new Promise<void>((resolve, reject) => engineSocket.close(error => error ? reject(error) : resolve()));
    }
    const advertised = wrongPort ? port === 65535 ? port - 1 : port + 1 : port;
    const child = spawn(executable, [script, "serve", ...(equals ? [`--port=${advertised}`] : ["--port", String(advertised)]), "--listen-port", String(port), "--host", host, ...(withEngine ? ["--child-engine", engine, "--engine-port", String(enginePort)] : [])], {
      windowsHide: true, stdio: ["pipe", "pipe", "pipe"], env: { ...officeEnvironment(), HOME: directory, USERPROFILE: directory, FIXTURE_STATUS: status },
    });
    child.stdin!.on("error", () => {});
    children.push(child);
    await new Promise<void>((resolve, reject) => {
      let stderr = "";
      const timer = setTimeout(() => reject(new Error("Owned fixture did not start: " + stderr)), 10000);
      child.stderr!.on("data", chunk => { stderr += String(chunk); });
      child.once("error", error => { clearTimeout(timer); reject(error); });
      child.once("exit", code => { clearTimeout(timer); reject(new Error(`Owned fixture exited ${code}: ${stderr}`)); });
      child.stdout!.once("data", () => { clearTimeout(timer); resolve(); });
    });
    return { child, port };
  }
  const discover = () => weclawRuntime(cli, new AbortController().signal);

  test("binds the gateway to its owned loopback listener and process identity", async () => {
    const fixture = await start({ executable: gateway, withEngine: true });
    const rows = await listGatewayListeners(engine, new AbortController().signal);
    expect(rows.listeners).toContainEqual(expect.objectContaining({ pid: fixture.child.pid, address: "127.0.0.1", port: fixture.port }));
    expect(chooseGatewayListener(rows, engine)).toEqual({ origin: `http://127.0.0.1:${fixture.port}`, identity: expect.stringContaining(`:${fixture.child.pid}:`) });
  }, 30000);

  test("does not bind unrelated processes from the same installation and Windows account", async () => {
    await start({ executable: gateway }); await start();
    const rows = await listGatewayListeners(engine, new AbortController().signal);
    expect(chooseGatewayListener(rows, engine)).toBeUndefined();
  }, 30000);

  test.each([{ host: "127.0.0.1", equals: false }, { host: "::1", equals: true }])("discovers the actual $host listener rather than assuming port 3009", async options => {
    const fixture = await start(options);
    expect(fixture.port).not.toBe(3009);
    const runtime = await discover();
    expect(runtime.origin).toBe(`http://${options.host === "::1" ? "[::1]" : options.host}:${fixture.port}`);
    expect(runtime.identity).toContain(`:${fixture.child.pid}`);
    expect(await fetch(runtime.origin).then(response => response.json())).toEqual({ fixture: "weclaw-runtime" });
  }, 30000);

  test("rejects a healthy lookalike from another executable", async () => {
    await start({ executable: process.execPath });
    await expect(discover()).rejects.toThrow(/verified Employee Assistant/);
  }, 30000);

  test("rejects a listener whose port disagrees with the engine command", async () => {
    await start({ wrongPort: true });
    await expect(discover()).rejects.toThrow(/verified Employee Assistant/);
  }, 30000);

  test("refuses to choose between two matching instances", async () => {
    await start(); await start();
    await expect(discover()).rejects.toThrow(/verified Employee Assistant/);
  }, 30000);

  test("changes identity when the same installation restarts on the same port", async () => {
    const first = await start(), before = await discover();
    await waitForExit(first.child, { signal: "SIGTERM" });
    await start({ port: first.port });
    const after = await discover();
    expect(after.origin).toBe(before.origin);
    expect(after.identity).not.toBe(before.identity);
  }, 30000);

  test("SSE reconnect proves a replacement Windows PID and drops the prior process snapshot", async () => {
    const first = await start({ status: "busy" }), before = await discover();
    const proofs: string[] = [];
    const hub = new WeclawEvents({ ...before,
      prove: async signal => { const proof = await weclawRuntime(cli, signal); proofs.push(proof.identity); return proof; },
      connect: async (origin, signal) => { const response = await fetch(origin + "/event", { signal }); return response.body!; },
      snapshot: async (origin, signal) => fetch(origin + "/status", { signal }).then(response => response.json() as Promise<Record<string, { type: string }>>),
    });
    try {
      hub.lease("ses_fixture");
      await expect.poll(() => hub.hint("ses_fixture")?.sessionStatus, { timeout: 12_000 }).toBe("busy");
      await waitForExit(first.child, { signal: "SIGTERM" });
      const next = await start({ port: first.port, status: "idle" });
      await expect.poll(() => hub.hint("ses_fixture")?.sessionStatus, { timeout: 12_000 }).toBe("idle");
      expect(proofs.at(-1)).toContain(`:${next.child.pid}`); expect(proofs.at(-1)).not.toBe(before.identity);
    } finally { await hub.close(); }
  }, 30000);
});
