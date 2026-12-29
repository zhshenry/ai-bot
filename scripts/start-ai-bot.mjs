import "../shared/require-supported-host.mjs";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";


const root = fileURLToPath(new URL("../", import.meta.url));
const dev = process.argv.includes("--dev");
if (!dev && !existsSync(join(root, ".aibot-scratch/build/ui", "index.html"))) throw new Error("Build AI Bot first: npm run build");
const port = Number(process.env.AI_BOT_PORT || process.env.ONOBOT_PORT || 18799);
const url = `http://127.0.0.1:${port}`;
const uiPort = Number(process.env.AI_BOT_UI_PORT || process.env.ONOBOT_UI_PORT || port + 2);
const rendererUrl = dev ? `http://127.0.0.1:${uiPort}` : url;
const web = process.argv.includes("--web");
const electron = web ? null : createRequire(import.meta.url)("electron");
const dataDir = process.env.AI_BOT_DATA_DIR || process.env.ONOBOT_DATA_DIR || join(homedir(), ".aibot");
for (const candidate of dev ? [port, port + 1, uiPort] : [port, port + 1]) {
  await new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(candidate, "127.0.0.1", () => probe.close(resolve));
  });
}
const env = { ...process.env, AI_BOT_DATA_DIR: dataDir, AI_BOT_COMPANION_DIR: join(dataDir, "companion"), AI_BOT_PORT: String(port),
  AI_BOT_WEBHOOK_PORT: String(port + 1), AI_BOT_UI_PORT: String(uiPort), AI_BOT_STATIC_DIR: join(root, ".aibot-scratch/build/ui"), ELECTRON_START_URL: rendererUrl,
  AI_BOT_DESKTOP_SERVER: web ? "0" : "1", ...(dev ? { AI_BOT_DEV_LAUNCH: "1" } : {}) };
if (dev) delete env.AI_BOT_STATIC_DIR;
const children = [];
let stopping = false;
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const child of children) child.kill();
}
function start(command, args) {
  const child = spawn(command, args, { cwd: root, env, stdio: "inherit", windowsHide: true });
  children.push(child);
  child.once("error", error => { console.error(error.message); stop(1); });
  child.once("exit", code => stop(code ?? 0));
  return child;
}
async function ready(address, child) {
  for (let attempt = 0; attempt < 120; attempt++) {
    if (stopping) return false;
    if (child.exitCode !== null || child.signalCode !== null) throw new Error(`AI Bot process exited (${child.exitCode ?? child.signalCode})`);
    try { if ((await fetch(address, { signal: AbortSignal.timeout(500) })).ok) return true; } catch {}
    await delay(500);
  }
  throw new Error(`AI Bot did not become ready: ${address}`);
}
process.once("SIGINT", () => stop());
process.once("SIGTERM", () => stop());
if (!web && process.platform === "win32" && process.arch === "x64") {
  console.log("AI Bot: 检查 Windows 屏幕控制组件…");
  await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [join(root, "scripts/prepare-cua-win.mjs"), "--current"], { cwd: root, env, stdio: "inherit", windowsHide: true });
    children.push(child);
    child.once("error", reject);
    child.once("exit", code => code === 0 || stopping ? resolve() : reject(new Error("Windows 屏幕控制组件准备失败，请运行 npm run build:cua:win 查看详细错误。")));
  });
  if (stopping) process.exit(process.exitCode ?? 0);
  if (dev && !env.AI_BOT_RESOURCES_PATH && !env.AI_BOT_AGENT_BROWSER_PATH?.trim()
    && !env.AI_BOT_CHROME_PATH?.trim() && !env.AGENT_BROWSER_EXECUTABLE_PATH?.trim()) {
    console.log("AI Bot: 检查内置浏览器，缺少本地资源时将自动下载…");
    try {
      const { prepareDevBrowser } = await import("./prepare-browser.mjs");
      Object.assign(env, await prepareDevBrowser(root));
    } catch (error) {
      env.AI_BOT_DEV_BROWSER_ERROR = `开发环境的内置浏览器准备失败（${error.message}）。请检查网络或本地资源后重启 pnpm dev。`;
      console.error(env.AI_BOT_DEV_BROWSER_ERROR);
    }
    if (stopping) process.exit(process.exitCode ?? 0);
  }
  if (dev && env.AI_BOT_PUBLIC_CONNECTOR_SOURCE === undefined) {
    const { publicConnectorSource } = await import("../server/connector-packages/source.ts");
    env.AI_BOT_PUBLIC_CONNECTOR_SOURCE = JSON.stringify(publicConnectorSource);
  }
}
const server = web ? start(process.execPath, ["--experimental-strip-types", "server/dev-server.ts"]) : null;
const ui = dev ? start(process.execPath, [join(root, "node_modules/vite/bin/vite.js"), "--strictPort"]) : null;
try {
  const checks = server ? [ready(`${url}/api/health`, server)] : [];
  if (ui) checks.push(ready(`${rendererUrl}/__ai_bot_dev_ready`, ui));
  if ((await Promise.all(checks)).every(Boolean) && !stopping) {
    console.log(`AI Bot: ${rendererUrl}\nAPI: ${url}\nData: ${dataDir}`);
    if (electron) start(electron, [root]);
  }
} catch (error) {
  stop(1);
  throw error;
}
