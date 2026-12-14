import { spawnSync, type ChildProcess } from "node:child_process";
import { createRequire } from "node:module";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { once } from "node:events";
import { rm } from "node:fs/promises";
import { afterEach, expect, test } from "vitest";
import { connectPeerBridge } from "./peer-bridge.ts";
import { launchWorkBuddyPipe } from "./workbuddy-bridge.ts";

const owned: Array<{ directory: string; child?: ChildProcess }> = [];
afterEach(async () => {
  for (const entry of owned.splice(0)) {
    if (entry.child?.pid && entry.child.exitCode === null) {
      const exited = once(entry.child, "exit");
      if (process.platform === "win32") spawnSync("taskkill", ["/PID", String(entry.child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" }); else entry.child.kill();
      await exited;
    }
    if (!entry.directory.startsWith(join(tmpdir(), "aibot-peer-pipe-"))) throw new Error("Unexpected fixture cleanup path.");
    await rm(entry.directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});
test.each(["qoder-cn-desktop", "trae-cn-desktop"] as const)("%s executes its serialized native bridge over a real isolated Electron pipe", async id => {
  const directory = mkdtempSync(join(tmpdir(), "aibot-peer-pipe-")), profile = join(directory, "profile"), heartbeat = join(directory, "heartbeat");
  const page = join(directory, "resources/app/out/vs/code/electron-browser/workbench/workbench.html"); mkdirSync(dirname(page), { recursive: true }); writeFileSync(page, "<html><body>Owned native Desktop protocol fixture</body></html>");
  const module = join(directory, "resources/app/node_modules/@byted-icube/ai-modules-chat/dist/index.mjs"); mkdirSync(dirname(module), { recursive: true });
  writeFileSync(module, `const row={chat_session_id:'native',user_id:'fixture-owner',env:'local',title:'Original',workspace_path:'C:\\\\fixture',status:'finished'};const core={chatApi:{getSession:async()=>({code:0,data:row}),listSessions:async()=>({code:0,data:{items:[row],next_page_token:'next'}}),getMessages:async()=>({code:0,data:{items:[{message_id:'u',role:'user',content:'Original fixture',message_index:1}]}})}};const stores={userStore:{currentUser:{get:()=>({userId:'fixture-owner',token:'private-fixture-token'})}}};export const __webpack_require__=(id)=>id===86523?{chatSessionService:core}:stores;`);
  const preload = join(directory, "preload.cjs");
  writeFileSync(preload, `const {contextBridge,ipcRenderer}=require('electron');contextBridge.exposeInMainWorld('qoderDesktop',{getPlatformInfo:()=>Promise.resolve({application:{version:'0.6.9'}}),getAuthState:()=>Promise.resolve({status:'signed-in',user:{id:'fixture-owner',token:'private-fixture-token'}}),applicationInvoke:(value)=>ipcRenderer.invoke('qoder',value),getCampaignStatus:()=>Promise.resolve({campaignPopupUrl:'https://campaign.qoder.com.cn/daily'}),openCampaignSurface:()=>Promise.resolve()});contextBridge.exposeInMainWorld('vscode',{ipcRenderer:{invoke:(channel)=>ipcRenderer.invoke('trae',channel)}});contextBridge.exposeInMainWorld('_VSCODE_PRODUCT_JSON',{appVersion:'3.4.25'});`);
  const main = join(directory, "main.cjs");
  writeFileSync(main, `const {app,BrowserWindow,ipcMain}=require('electron');const fs=require('node:fs');app.setPath('userData',${JSON.stringify(profile)});let tick=0;setInterval(()=>fs.writeFileSync(${JSON.stringify(heartbeat)},String(++tick)),100);ipcMain.handle('qoder',(_event,request)=>{let value;if(request.method==='system.describe')value={endpointId:'fixture-local',productId:'qoder-cn'};else if(request.method==='chatSessions.list')value={items:[{session:{authorityEndpointId:'fixture-local',sessionId:'native'},title:'Original',workingDirectory:'C:\\\\fixture',state:'ready',model:'original'}],nextCursor:'next'};else throw Error('Unexpected native method');return {ok:true,value}});ipcMain.handle('trae',()=>({status:200,data:{enable:true,checked_in:false,credits:50}}));app.whenReady().then(()=>{const win=new BrowserWindow({show:false,webPreferences:{preload:${JSON.stringify(preload)},contextIsolation:true}});win.loadFile(${JSON.stringify(page)});});`);
  if (id === "qoder-cn-desktop") writeFileSync(main, readFileSync(main, "utf8").replace("const win=new BrowserWindow", `let claimed=false;require('electron').session.defaultSession.protocol.interceptBufferProtocol('https',(request,callback)=>{const headers={'access-control-allow-origin':'https://campaign.qoder.com.cn','access-control-allow-headers':'content-type','access-control-allow-methods':'GET,POST,OPTIONS','access-control-expose-headers':'date','date':new Date().toUTCString()};if(request.url.startsWith('https://campaign.qoder.com.cn/'))return callback({mimeType:'text/html',headers,data:Buffer.from('<html><body>Owned activity fixture</body></html>')});if(!request.url.startsWith('https://openapi.qoder.com.cn/sash/api/v1/me/campaigns'))return callback({error:-10});if(request.method==='POST')claimed=true;const data=request.url.endsWith('/claim')?{benefit:{amount:100}}:{campaigns:[{campaignId:'daily',campaignKey:'daily_credits',claimStatus:claimed?'CLAIMED':'CLAIMABLE',actionType:'CLAIM_BENEFIT',benefit:{kind:'CREDITS',amount:100}}]};callback({mimeType:'application/json',headers,data:Buffer.from(JSON.stringify({code:0,data}))})});const win=new BrowserWindow`));
  const entry: { directory: string; child?: ChildProcess } = { directory }; owned.push(entry);
  const env: NodeJS.ProcessEnv = { ...process.env, APPDATA: join(directory, "home"), LOCALAPPDATA: join(directory, "home"), USERPROFILE: join(directory, "home"), HOME: join(directory, "home") }; delete env.ELECTRON_RUN_AS_NODE; delete env.NODE_OPTIONS;
  const value = await connectPeerBridge({ id, version: id === "qoder-cn-desktop" ? "0.6.9" : "3.4.25", executable: join(directory, "fixture.exe") }, AbortSignal.timeout(45000), () => {
    const child = launchWorkBuddyPipe(createRequire(import.meta.url)("electron") as string, [main, "--remote-debugging-pipe"], env); entry.child = child; return { child, pageUrl: pathToFileURL(page).href };
  });
  expect(value.identity.account).toBe("fixture-owner"); const listed = await value.bridge.request<any>("list", { limit: 20 }, AbortSignal.timeout(8000)); expect(listed.threads[0].title).toBe("Original"); expect(listed.nextCursor).toBe("next"); expect(JSON.stringify(listed)).not.toContain("private-fixture-token");
  if (id === "qoder-cn-desktop") {
    const status = await value.bridge.request<any>("checkin-status", {}, AbortSignal.timeout(20000)); expect(status.campaigns[0].claimStatus).toBe("CLAIMABLE"); expect(status.date).toBeTruthy();
    expect(await value.bridge.request("checkin-claim", { campaignId: "daily" }, AbortSignal.timeout(20000))).toMatchObject({ confirmed: true });
    expect((await value.bridge.request<any>("checkin-status", {}, AbortSignal.timeout(20000))).campaigns[0].claimStatus).toBe("CLAIMED");
  }
  value.bridge.disconnect(); await expect(value.bridge.request("list", {}, AbortSignal.timeout(2000))).rejects.toThrow("offline"); await value.bridge.reconnect(AbortSignal.timeout(8000));
  const before = Number(readFileSync(heartbeat, "utf8")); value.bridge.dispose(); await expect.poll(() => Number(readFileSync(heartbeat, "utf8")), { timeout: 3000 }).toBeGreaterThan(before + 2); expect(entry.child?.exitCode).toBeNull();
}, 60000);
