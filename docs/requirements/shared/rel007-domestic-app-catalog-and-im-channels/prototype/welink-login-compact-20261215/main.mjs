import { app, BrowserWindow, ipcMain } from "electron";
import { createServer } from "node:http";
import { existsSync, readFileSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { extname, join, resolve } from "node:path";
import { installFeedback } from "../../../../../../electron/feedback-ipc.mjs";
import { WelinkCli } from "../../../../../../shared/welink-cli.mjs";

const root = resolve(import.meta.dirname, "../../../../../.."), directory = process.env.AI_BOT_LOGIN_FIXTURE;
if (!directory || !directory.startsWith(join(root, ".aibot-scratch"))) throw new Error("Isolated fixture directory required");
const output = join(directory, "ui"), readyFile = join(directory, "authenticated"), scannedFile = join(directory, "scanned"), external = [];
const cli = new WelinkCli(join(directory, "preferences"), [join(directory, "tools")], { PATH: "", ProgramFiles: join(directory, "absent"), "ProgramFiles(x86)": join(directory, "absent") }, async () => []);
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://127.0.0.1");
    if (url.pathname === "/fixture") {
      const text = await Array.fromAsync(req).then(chunks => Buffer.concat(chunks).toString()), body = text ? JSON.parse(text) : {};
      for (const [flag, file] of [["ready", readyFile], ["scanned", scannedFile]]) if (body[flag] === true) writeFileSync(file, "fixture"); else if (body[flag] === false && existsSync(file)) unlinkSync(file);
      const calls = existsSync(join(directory, "calls.txt")) ? readFileSync(join(directory, "calls.txt"), "utf8").trim().split("\n") : [];
      res.setHeader("content-type", "application/json"); return res.end(JSON.stringify({ calls, external, authenticated: existsSync(readyFile) }));
    }
    const file = url.pathname.startsWith("/assets/") ? join(root, ".aibot-scratch/build/ui", url.pathname) : join(output, url.pathname === "/" ? "index.html" : url.pathname);
    if (!existsSync(file) || !statSync(file).isFile()) { res.writeHead(404); return res.end(); }
    res.setHeader("content-type", ({ ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2" })[extname(file)] || "application/octet-stream");
    res.end(readFileSync(file));
  } catch (error) { res.writeHead(400, { "content-type": "application/json" }); res.end(JSON.stringify({ error: String(error) })); }
});
app.setPath("userData", join(directory, "profile"));
app.whenReady().then(async () => {
  await new Promise(done => server.listen(0, "127.0.0.1", done));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const win = new BrowserWindow({ width: 780, height: 900, show: false, webPreferences: { preload: join(root, "electron/preload.cjs"), contextIsolation: true, sandbox: true, offscreen: true, backgroundThrottling: false, additionalArguments: ["--aibot-local-origin=" + origin] } });
  installFeedback({ app, ipcMain, cli, installer: { snapshot: () => ({ phase: "idle" }) },
    clipboard: { writeText() { throw new Error("No clipboard in this fixture"); } },
    shell: { openExternal: async url => { external.push(url); } },
    dialog: { showOpenDialog: async () => ({ canceled: true, filePaths: [] }) },
    network: { read: async () => ({ company: true, online: false, checkedAt: Date.now() }) },
    request: async () => { throw new Error("No external network in this fixture"); },
    loginOptions: { terminal: async exe => { external.push({ terminal: exe }); } },
    allowed: event => event.sender === win.webContents && event.senderFrame === win.webContents.mainFrame && new URL(event.senderFrame.url).origin === origin,
    owner: () => win,
  });
  await win.loadURL(origin); writeFileSync(join(directory, "ready.json"), JSON.stringify({ origin }));
  app.on("window-all-closed", () => { server.close(); app.quit(); });
}).catch(error => { console.error(error); app.exit(1); });
