import { app, BrowserWindow, ipcMain } from "electron";
import { createServer } from "node:http";
import { existsSync, mkdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, extname, join, resolve } from "node:path";
import { installFeedback } from "../../../../../../electron/feedback-ipc.mjs";
import { WelinkCli } from "../../../../../../shared/welink-cli.mjs";

const root = resolve(import.meta.dirname, "../../../../../.."), directory = process.env.WELINK_FIXTURE_DIR;
if (!directory || !directory.startsWith(join(root, ".aibot-scratch"))) throw new Error("Isolated fixture directory required");
const output = join(directory, "ui"), selected = join(directory, "Portable 工具", "welink-cli.exe"), automaticRoot = join(directory, "Custom UniAssistant");
const automatic = join(automaticRoot, "resources", "bundled", "opencode", "welink-cli.exe");
const managedRoot = join(directory, "managed"), managed = join(managedRoot, "welink", "welink-cli.exe");
for (const file of [selected, automatic]) { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, "Fixture, never execute"); }
const env = { PATH: "", ProgramFiles: join(directory, "absent"), "ProgramFiles(x86)": join(directory, "absent") };
const cli = new WelinkCli(join(directory, "feedback"), [managedRoot], env, async () => [automaticRoot]);
const native = new WelinkCli(join(directory, "office"), [], env, async () => [automaticRoot]);
let choice = "selected", phase = "idle", installs = 0, calls = [];
const installer = { snapshot: () => ({ phase }), install: async () => { installs++; phase = "checking"; return { phase }; } };
const status = () => ({ id: "welink", supported: true, available: Boolean(native.resolve()), executable: native.resolve() || "", configured: false, connected: false, cliPath: native.resolve(), cliSelectedPath: native.selectedPath, cliInstall: { phase: "idle" } });
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://127.0.0.1");
    const body = req.method === "POST" ? JSON.parse(await Array.fromAsync(req).then(chunks => Buffer.concat(chunks).toString()) || "{}") : {};
    let value;
    if (url.pathname === "/fixture") {
      if (body.choice) choice = body.choice;
      if (body.remove === "selected" && existsSync(selected)) unlinkSync(selected);
      if (body.remove === "automatic" && existsSync(automatic)) unlinkSync(automatic);
      if (body.restore === "selected") writeFileSync(selected, "Fixture, never execute");
      if (body.complete) { mkdirSync(dirname(managed), { recursive: true }); writeFileSync(managed, "Fixture installed exe, never execute"); phase = "done"; }
      value = { selected, automatic, managed, installs, calls };
    } else if (url.pathname === "/api/mcp/servers") value = { servers: [] };
    else if (url.pathname.startsWith("/api/native-office/welink")) {
      calls.push({ method: req.method, path: url.pathname, body });
      if (url.pathname.endsWith("/cli")) native.select(body.executable);
      await native.refresh(); value = status();
    } else {
      const file = url.pathname.startsWith("/assets/") ? join(root, ".aibot-scratch/build/ui", url.pathname) : join(output, url.pathname === "/" ? "index.html" : url.pathname);
      if (!existsSync(file) || !statSync(file).isFile()) { res.writeHead(404); return res.end(); }
      res.setHeader("content-type", ({ ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2" })[extname(file)] || "application/octet-stream");
      return res.end(readFileSync(file));
    }
    res.setHeader("content-type", "application/json"); res.end(JSON.stringify(value));
  } catch (error) { res.writeHead(400, { "content-type": "application/json" }); res.end(JSON.stringify({ error: String(error) })); }
});
app.setPath("userData", join(directory, "profile"));
app.whenReady().then(async () => {
await new Promise(done => server.listen(0, "127.0.0.1", done));
const origin = `http://127.0.0.1:${server.address().port}`;
const win = new BrowserWindow({ width: 1440, height: 900, show: false, webPreferences: { preload: join(root, "electron/preload.cjs"), contextIsolation: true, sandbox: true, offscreen: true, backgroundThrottling: false, additionalArguments: ["--aibot-local-origin=" + origin] } });
installFeedback({ app, ipcMain, cli, installer, clipboard: { writeText() { throw new Error("No clipboard in this fixture"); } }, shell: { openExternal() { throw new Error("No external application in this fixture"); } },
  network: { read: async () => ({ company: true, online: false, checkedAt: Date.now() }) },
  dialog: { showOpenDialog: async () => choice === "cancel" ? { canceled: true, filePaths: [] } : { canceled: false, filePaths: [choice === "wrong" ? join(directory, "SKILL.md") : selected] } },
  request: async () => { throw new Error("No external network in this fixture"); },
  allowed: event => event.sender === win.webContents && event.senderFrame === win.webContents.mainFrame && new URL(event.senderFrame.url).origin === origin, owner: () => win,
});
await win.loadURL(origin);
writeFileSync(join(directory, "ready.json"), JSON.stringify({ origin }));
app.on("window-all-closed", () => { server.close(); app.quit(); });
}).catch(error => { console.error(error); app.exit(1); });
