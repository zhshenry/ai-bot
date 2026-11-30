import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, request } from "node:http";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { serverChildLaunch } from "../electron/server-child-launch.mjs";
import { createLocalComputerGrant } from "../electron/local-computer-grant.mjs";
import { installServerSessions } from "../electron/server-session.mjs";
import { acquireDataDirLease } from "../electron/data-dir-lease.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const flag = "--ai-bot-source-desktop-fixture";
const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jBv0AAAAASUVORK5CYII=";

async function until(read, accept, label, timeout = 30_000) {
  const deadline = Date.now() + timeout;
  do {
    const value = await read();
    if (accept(value)) return value;
    await delay(50);
  } while (Date.now() < deadline);
  throw new Error(`Timed out: ${label}`);
}

async function listen(server) {
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  return server.address().port;
}

if (!process.versions.electron) {
  const output = mkdtempSync(join(tmpdir(), "ai-bot-source-desktop-"));
  const home = join(output, "home");
  mkdirSync(home);
  const env = { HOME: home, USERPROFILE: home, APPDATA: home, LOCALAPPDATA: home, TEMP: home, TMP: home,
    PATH: dirname(process.execPath), SystemRoot: process.env.SystemRoot, WINDIR: process.env.WINDIR, ComSpec: process.env.ComSpec };
  const child = spawn(createRequire(import.meta.url)("electron"), [fileURLToPath(import.meta.url), flag, output, process.execPath], {
    env, cwd: home, windowsHide: true, stdio: ["ignore", "pipe", "pipe"],
  });
  console.log(JSON.stringify({ evidence: output, fixturePid: child.pid }));
  child.stdout.on("data", (bytes) => appendFileSync(join(output, "electron.log"), bytes));
  child.stderr.on("data", (bytes) => appendFileSync(join(output, "electron.log"), bytes));
  const watchdog = setTimeout(() => child.kill(), 100_000);
  const code = await new Promise((resolve, reject) => { child.once("error", reject); child.once("exit", resolve); });
  clearTimeout(watchdog);
  console.log(JSON.stringify({ evidence: output, exitCode: code }));
  assert.equal(code, 0, `See ${join(output, "electron.log")}`);
  assert.equal(JSON.parse(readFileSync(join(output, "receipt.json"), "utf8")).passed, true);
} else {
  assert.ok(process.argv.includes(flag));
  assert.ok(["win32"].includes(process.platform), "This inert driver fixture covers Windows descriptors");
  const [output, runtime] = process.argv.slice(process.argv.indexOf(flag) + 1);
  const home = join(output, "home"), data = join(home, "data"), ui = join(home, "ui");
  const ledger = join(home, "driver.jsonl");
  const { app, BrowserWindow, ipcMain, session, utilityProcess } = await import("electron");
  app.setPath("home", home); app.setPath("userData", join(home, "profile")); app.setPath("sessionData", join(home, "profile"));
  app.commandLine.appendSwitch("disable-background-networking");
  app.on("window-all-closed", () => {});
  let serverChild, lease, httpProxy, modelServer;
  const windows = [];
  void app.whenReady().then(async () => {
  try {
    mkdirSync(data); mkdirSync(ui);
    writeFileSync(join(home, "package.json"), JSON.stringify({ type: "commonjs" }));
    writeFileSync(join(ui, "index.html"), "<!doctype html><title>Isolated desktop control</title><h1>Synthetic screen fixture</h1>");
    writeFileSync(join(home, "mcp"), `const fs=require('node:fs'),rl=require('node:readline');
rl.createInterface({input:process.stdin}).on('line',line=>{const m=JSON.parse(line);if(m.id===undefined)return;
const result=m.method==='initialize'?{protocolVersion:'2024-11-05',capabilities:{tools:{}},serverInfo:{name:'inert-screen',version:'1'}}:
m.method==='tools/list'?{tools:[{name:'screenshot',description:'Synthetic screen only',inputSchema:{type:'object',properties:{}}}]}:
m.method==='tools/call'?(fs.appendFileSync(${JSON.stringify(ledger)},JSON.stringify({name:m.params.name})+'\\n'),{content:[{type:'image',mimeType:'image/png',data:${JSON.stringify(png)}},{type:'text',text:'synthetic screen only'}]}):{};
process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:m.id,result})+'\\n');});`);
    writeFileSync(join(data, "config.json"), JSON.stringify({ features: { smartSetupChoices: false } }));
    const probe = createServer(); const port = await listen(probe); await new Promise(resolve => probe.close(resolve));
    const webhookProbe = createServer(); const webhookPort = await listen(webhookProbe); await new Promise(resolve => webhookProbe.close(resolve));
    const base = `http://127.0.0.1:${port}`, token = randomBytes(32).toString("base64url");
    let ready = false, uiPort = null;
    installServerSessions({ app, defaultSession: session.defaultSession, serverPort: () => port, rendererPort: () => uiPort, ownerToken: () => ready ? token : null });
    ipcMain.handle("screen:frame", () => `data:image/png;base64,${png}`);
    lease = acquireDataDirLease(data);
    const connection = { mode: "embedded", status: "ready", socketPath: join(home, "inert.sock"), mcpCommand: runtime, mcpArgs: ["mcp"], mcpEnv: {} };
    const grant = createLocalComputerGrant({ connection: () => connection });
    const launch = serverChildLaunch({ sourceRoot: root, resourcesPath: "/unused", userData: join(home, "profile") });
    serverChild = utilityProcess.fork(launch.entry, [], { cwd: home, stdio: ["ignore", "pipe", "pipe"], env: {
      ...process.env, ...lease.utilityServerLeaseEnvironment(), AI_BOT_DATA_DIR: data, AI_BOT_STATIC_DIR: ui,
      AI_BOT_PORT: String(port), AI_BOT_WEBHOOK_PORT: String(webhookPort), AI_BOT_DESKTOP_PARENT: "1", AI_BOT_USER_DATA: join(home, "profile"),
    } });
    serverChild.stdout.on("data", bytes => appendFileSync(join(output, "server.log"), bytes));
    serverChild.stderr.on("data", bytes => appendFileSync(join(output, "server.log"), bytes));
    let serverExited = false;
    serverChild.once("exit", code => { serverExited = true; appendFileSync(join(output, "server.log"), `server exited ${code}\n`); });
    serverChild.on("message", message => {
      if (message?.type === "ai-bot:vault-key-request") serverChild.postMessage({ type: "ai-bot:vault-key", dataDir: data, key: "ab".repeat(32) });
    });
    serverChild.once("spawn", () => {
      appendFileSync(join(output, "server.log"), `server spawned ${serverChild.pid}\n`);
      serverChild.postMessage({ type: "ai-bot:desktop-mutation-token", token });
      grant.attach(serverChild, child => child === serverChild);
    });
    await until(async () => { if (serverExited) throw new Error(`Source backend exited; see ${join(output, "server.log")}`); try { return (await fetch(base + "/api/health")).ok; } catch { return false; } }, Boolean, "source backend health");
    serverChild.postMessage({ type: "ai-bot:desktop-mutation-token", token });
    grant.attach(serverChild, child => child === serverChild);
    ready = true;
    const open = async (origin) => {
      const win = new BrowserWindow({ show: false, width: 600, height: 400, webPreferences: {
        contextIsolation: true, nodeIntegration: false, sandbox: true, preload: join(root, "electron/preload.cjs"), additionalArguments: [`--aibot-local-origin=${origin}`],
      } });
      windows.push(win); await win.loadURL(origin); return win;
    };
    const api = async (win, method, path, body) => win.webContents.executeJavaScript(`(async()=>{const r=await fetch(${JSON.stringify(path)},{method:${JSON.stringify(method)},headers:{'content-type':'application/json'},${body === undefined ? "" : `body:${JSON.stringify(JSON.stringify(body))},`} });return {status:r.status,body:await r.json()};})()`);
    const ok = async (win, method, path, body) => { const result = await api(win, method, path, body); assert.ok(result.status < 400, `${method} ${path}: ${JSON.stringify(result)}`); return result.body; };
    const direct = await open(base);
    assert.equal(await direct.webContents.executeJavaScript("typeof process"), "undefined");
    assert.equal(await direct.webContents.executeJavaScript("window.ogb.screenFrame()"), `data:image/png;base64,${png}`);
    await ok(direct, "GET", "/api/bots?messages=0");
    httpProxy = createServer((incoming, outgoing) => {
      if (!incoming.url.startsWith("/api/")) { outgoing.setHeader("content-type", "text/html"); outgoing.end(readFileSync(join(ui, "index.html"))); return; }
      const forwarding = request(base + incoming.url, { method: incoming.method, headers: incoming.headers }, response => { outgoing.writeHead(response.statusCode, response.headers); response.pipe(outgoing); });
      forwarding.on("error", error => { outgoing.writeHead(502); outgoing.end(error.message); }); incoming.pipe(forwarding);
    });
    uiPort = await listen(httpProxy);
    const dev = await open(`http://127.0.0.1:${uiPort}`);
    await ok(dev, "GET", "/api/bots?messages=0");
    assert.equal(await dev.webContents.executeJavaScript("window.ogb.screenFrame()"), `data:image/png;base64,${png}`);
    const anonymous = await fetch(base + "/api/bots", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Untrusted" }) });
    assert.ok(anonymous.status >= 400, "a separate loopback client must not become the desktop owner");
    const modelRequests = [];
    modelServer = createServer(async (req, res) => {
      if (req.method === "GET") { res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ data: [{ id: "fixture-model" }] })); return; }
      let raw = ""; for await (const chunk of req) raw += chunk;
      const body = JSON.parse(raw), messages = body.messages ?? [];
      const names = (body.tools ?? []).map(tool => tool.function.name);
      modelRequests.push({ names, replies: messages.filter(message => message.role === "tool").map(message => message.content) });
      writeFileSync(join(output, "model-requests.json"), JSON.stringify(modelRequests, null, 2));
      const screenshot = names.find(name => name.endsWith("screenshot"));
      const used = messages.some(message => message.role === "tool");
      const call = screenshot && !used;
      const delta = call ? { tool_calls: [{ index: 0, id: "fixture-screen", type: "function", function: { name: screenshot, arguments: "{}" } }] } : { content: "SYNTHETIC_SCREEN_OK" };
      const frame = { id: "source-desktop-fixture", object: "chat.completion.chunk", created: 1, model: body.model };
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.end([{ ...frame, choices: [{ index: 0, delta: { role: "assistant", ...delta }, finish_reason: null }] },
        { ...frame, choices: [{ index: 0, delta: {}, finish_reason: call ? "tool_calls" : "stop" }], usage: { prompt_tokens: 10, completion_tokens: 3, total_tokens: 13 } },
      ].map(chunk => "data: " + JSON.stringify(chunk) + "\n\n").join("") + "data: [DONE]\n\n");
    });
    const modelPort = await listen(modelServer);
    const connectionModel = await ok(dev, "POST", "/api/instances/pi-agent", { displayName: "Inert Pi API", url: `http://127.0.0.1:${modelPort}/v1`, models: ["fixture-model"] });
    const { bot } = await ok(dev, "POST", "/api/bots", { name: "Inert screen bot", modelSelection: { instanceId: connectionModel.instanceId, model: "fixture-model" } });
    await ok(dev, "PATCH", `/api/bots/${bot.id}`, { cwd: home });
    await ok(dev, "PATCH", `/api/bots/${bot.id}/tasks/${bot.threadId}`, { surface: "local" });
    await until(async () => (await ok(dev, "GET", "/api/computers/bots")).rows.filter(row => row.botId === bot.id),
      rows => rows.some(row => row.kind === "local" && row.state === "ready"), "ready computer grant");
    await ok(dev, "POST", `/api/bots/${bot.id}/messages`, { text: "Inspect the synthetic screen only.", threadId: bot.threadId });
    await until(async () => (await ok(dev, "GET", "/api/bots?messages=30")).bots.find(row => row.id === bot.id),
      row => row && !row.busy && row.messages.some(message => message.text?.includes("SYNTHETIC_SCREEN_OK")), "Pi tool loop completion");
    assert.ok(modelRequests.some(request => request.names.some(name => name.endsWith("screenshot"))), "Pi must receive the local screenshot tool");
    assert.deepEqual(readFileSync(ledger, "utf8").trim().split("\n").map(line => JSON.parse(line).name), ["screenshot"]);
    assert.ok(modelRequests.length >= 2, "Pi must return the screenshot result to the model before the final reply");
    assert.ok(modelRequests.some(request => request.replies.some(reply => JSON.stringify(reply).includes("synthetic screen only"))), "the model must receive the screenshot tool result");
    writeFileSync(join(output, "receipt.json"), JSON.stringify({ passed: true, platform: process.platform, sourceEntry: launch.entry, checks: [
      "real Electron utility-process parent port", "production local-computer grant", "direct renderer owner authentication", "development API proxy owner authentication",
      "production Vault unlock handshake", "ready-phase desktop identity and computer grant", "production preload synthetic screen preview", "anonymous mutation refused",
      "real Pi Agent SDK tool loop with a local fake model", "turn-scoped MCP proxy completed synthetic screenshot",
    ], limitations: "The fixture parent exercises the production launch/grant/session/preload helpers with an inert driver. It does not run the full main module, inspect a real screen, perform native input, or call a real model." }, null, 2));
  } catch (error) {
    console.error(error); process.exitCode = 1;
  } finally {
    modelServer?.close();
    for (const win of windows) if (!win.isDestroyed()) win.destroy();
    httpProxy?.close();
    if (serverChild) { const exited = new Promise(resolve => serverChild.once("exit", resolve)); serverChild.kill(); await Promise.race([exited, delay(9_500)]); }
    lease?.release(); app.exit(process.exitCode || 0);
  }
  }).catch(error => { console.error(error); app.exit(1); });
}
