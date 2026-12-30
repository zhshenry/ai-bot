import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:net";
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { basename, dirname } from "node:path";

export async function until(read, timeout = 30_000, label = "desktop state") {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) { const value = await read(); if (value) return value; await new Promise(resolve => setTimeout(resolve, 200)); }
  throw new Error("Timed out waiting for " + label);
}
export async function waitForUpgradeCommit(executable, restarted, installedProcess) {
  const directory = dirname(executable);
  const backup = basename(directory) + ".previous-";
  // The staged installer removes its backup only after the main window confirms startup.
  await until(() => !readdirSync(dirname(directory)).some(name => name.startsWith(backup)), 150_000, "installer startup confirmation");
  assert.deepEqual(await installedProcess(), restarted, "The automatically restarted application must still be running");
}
export const freePort = () => new Promise((resolve, reject) => {
  const server = createServer(); server.once("error", reject); server.listen(30_000 + Math.floor(Math.random() * 20_000), "127.0.0.1", () => { const port = server.address().port; server.close(() => resolve(port)); });
});
export async function connectPage(port, matches) {
  const target = await until(async () => {
    try { return (await fetch(`http://127.0.0.1:${port}/json/list`).then(response => response.json())).find(target => target.type === "page" && matches(target.url)); } catch { return undefined; }
  }, 60_000, "debug page");
  const socket = new WebSocket(target.webSocketDebuggerUrl), pending = new Map(); let id = 0, onLoad;
  await new Promise((resolve, reject) => { socket.addEventListener("open", resolve, { once: true }); socket.addEventListener("error", reject, { once: true }); });
  socket.addEventListener("message", event => {
    const message = JSON.parse(String(event.data)), call = pending.get(message.id);
    if (message.method === "Page.loadEventFired") onLoad?.();
    if (!call) return;
    pending.delete(message.id); clearTimeout(call.timer);
    if (message.error) call.reject(new Error(call.method + ": " + message.error.message)); else call.resolve(message.result);
  });
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const current = ++id, timer = setTimeout(() => { pending.delete(current); reject(new Error("DevTools timed out: " + method)); }, 30_000);
    pending.set(current, { resolve, reject, timer, method }); socket.send(JSON.stringify({ id: current, method, params }));
  });
  return {
    send,
    async reload() {
      await send("Page.enable");
      let timer;
      const loaded = new Promise((resolve, reject) => {
        onLoad = resolve;
        timer = setTimeout(() => reject(new Error("DevTools timed out: Page.loadEventFired")), 30_000);
      });
      try { await Promise.all([send("Page.reload"), loaded]); }
      finally { clearTimeout(timer); onLoad = undefined; }
    },
    async evaluate(expression) {
      const result = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true });
      if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
      return result.result.value;
    },
    async capture(path) { const result = await send("Page.captureScreenshot", { format: "png" }); mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, Buffer.from(result.data, "base64")); },
    close() { for (const call of pending.values()) { clearTimeout(call.timer); call.reject(new Error("Debug session closed")); } pending.clear(); socket.close(); },
  };
}
export async function launchDesktop({ executable, args = [], profile, env, log }) {
  const port = await freePort();
  const environment = { ...process.env, ...env };
  delete environment.ELECTRON_RUN_AS_NODE;
  const child = spawn(executable, [...args, "--user-data-dir=" + profile, "--remote-debugging-address=127.0.0.1", "--remote-debugging-port=" + port], { env: environment, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
  console.log("Isolated desktop", JSON.stringify({ pid: child.pid, port, profile }));
  let output = "";
  child.stdout.on("data", chunk => { output += chunk; }); child.stderr.on("data", chunk => { output += chunk; });
  child.once("error", error => { output += error.message; });
  return { child, port,
    async close() {
      if (child.exitCode === null && child.signalCode === null) {
        if (process.platform === "win32") spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" }); else child.kill("SIGTERM");
        await Promise.race([new Promise(resolve => child.once("exit", resolve)), new Promise(resolve => setTimeout(resolve, 5000))]);
      }
      if (log) { mkdirSync(dirname(log), { recursive: true }); writeFileSync(log, output); }
    },
  };
}
