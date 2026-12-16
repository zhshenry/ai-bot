import { spawnSync, type ChildProcess } from "node:child_process";
import { createRequire } from "node:module";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { once } from "node:events";
import { rm } from "node:fs/promises";
import { afterEach, expect, test } from "vitest";
import { connectWorkBuddyBridge, launchWorkBuddyPipe } from "./workbuddy-bridge.ts";

const owned: Array<{ directory: string; child?: ChildProcess }> = [];
afterEach(async () => {
  for (const entry of owned.splice(0)) {
    if (entry.child?.pid && entry.child.exitCode === null) {
      const exited = once(entry.child, "exit");
      if (process.platform === "win32") spawnSync("taskkill", ["/PID", String(entry.child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
      else entry.child.kill();
      await exited;
    }
    if (!entry.directory.startsWith(join(tmpdir(), "aibot-workbuddy-pipe-"))) throw new Error("Unexpected fixture cleanup path.");
    await rm(entry.directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test.each([
  { version: "5.13.1" }, { version: "5.12.3" }, { version: "5.13.2" },
  { version: "5.13.2", problem: "protocol" }, { version: "5.13.2", problem: "login" },
] as const)("WorkBuddy $version $problem uses an isolated Electron private pipe", async config => {
  const problem = "problem" in config ? config.problem : undefined;
  const directory = mkdtempSync(join(tmpdir(), "aibot-workbuddy-pipe-")), profile = join(directory, "profile");
  const renderer = join(directory, "index.html");
  writeFileSync(renderer, "<html><body>Owned WorkBuddy protocol fixture</body></html>");
  writeFileSync(join(directory, "preload.cjs"), `const {contextBridge,ipcRenderer}=require('electron');contextBridge.exposeInMainWorld('workbuddyDesktop',{appVersion:${JSON.stringify(config.version)}});contextBridge.exposeInMainWorld('__wbInvoke',(channel,options,...args)=>ipcRenderer.invoke('native',channel,args));contextBridge.exposeInMainWorld('__wbEventBridge',${problem === "protocol" ? "{}" : "()=>()=>{}"});`);
  const heartbeat = join(directory, "heartbeat");
  writeFileSync(join(directory, "main.cjs"), `const {app,BrowserWindow,ipcMain}=require('electron');const fs=require('node:fs');app.setPath('userData',${JSON.stringify(profile)});let beat=0;fs.writeFileSync(${JSON.stringify(heartbeat)},String(beat));setInterval(()=>fs.writeFileSync(${JSON.stringify(heartbeat)},String(++beat)),100);ipcMain.handle('native',(_event,channel,args)=>{if(channel==='auth:getAccount')return {uid:'fixture-user'};if(channel==='session:get')return {sessionId:'native-chat',userId:'fixture-user',cwd:'C:\\\\fixture-project',status:'completed',isProcessing:false,config:{model:'original'}};throw Error('Unexpected native call '+channel)});app.whenReady().then(()=>{const window=new BrowserWindow({show:false,webPreferences:{preload:${JSON.stringify(join(directory, "preload.cjs"))},contextIsolation:true}});window.loadFile(${JSON.stringify(renderer)});});`);
  if (problem === "login") writeFileSync(join(directory, "main.cjs"), readFileSync(join(directory, "main.cjs"), "utf8").replace("return {uid:'fixture-user'}", "return null"));
  const entry: { directory: string; child?: ChildProcess } = { directory }; owned.push(entry);
  const env: NodeJS.ProcessEnv = { ...process.env, APPDATA: join(directory, "home"), LOCALAPPDATA: join(directory, "home"), USERPROFILE: join(directory, "home"), HOME: join(directory, "home") }; delete env.ELECTRON_RUN_AS_NODE; delete env.NODE_OPTIONS;
  const connected = connectWorkBuddyBridge({ installation: join(directory, "WorkBuddy-app.exe"), profile, authFile: join(directory, "auth.info") }, "fixture-user", AbortSignal.timeout(45_000), () => {
    const executable = createRequire(import.meta.url)("electron") as string;
    const child = launchWorkBuddyPipe(executable, [join(directory, "main.cjs"), "--remote-debugging-pipe"], env);
    entry.child = child; return { child, pageUrl: pathToFileURL(renderer).href };
  });
  if (problem) { await expect(connected).rejects.toMatchObject({ problem }); return; }
  const bridge = await connected;
  expect(bridge.alive).toBe(true);
  expect(await bridge.request("inspect", { sessionId: "native-chat", project: "C:\\fixture-project" }, AbortSignal.timeout(8000))).toMatchObject({ sessionId: "native-chat", model: "original" });
  bridge.disconnect();
  expect(bridge.alive).toBe(false);
  await expect(bridge.request("create", { project: "C:\\fixture-project" }, AbortSignal.timeout(8000))).rejects.toThrow("disconnected");
  expect(entry.child?.exitCode).toBeNull();
  await bridge.reconnect(AbortSignal.timeout(8000));
  expect(bridge.alive).toBe(true);
  const before = Number(readFileSync(heartbeat, "utf8"));
  bridge.dispose();
  await expect(bridge.request("probe", {}, AbortSignal.timeout(8000))).rejects.toThrow("disconnected");
  await expect.poll(() => Number(readFileSync(heartbeat, "utf8")), { timeout: 3000 }).toBeGreaterThan(before + 2);
  expect(entry.child?.exitCode).toBeNull();
}, 60_000);
