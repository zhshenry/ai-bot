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
import { PeerBridgeError } from "./peer-protocol.ts";
import { enableDesktopTitles } from "./session-mapping.fixture.ts";

const owned: Array<{ directory: string; child?: ChildProcess }> = [];
function readHeartbeat(file: string) {
  try {
    const value = readFileSync(file, "utf8");
    return /^\d+$/.test(value) ? Number(value) : 0;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return 0;
    throw error;
  }
}

test("a bridge can connect before the first complete heartbeat", () => {
  const directory = mkdtempSync(join(tmpdir(), "aibot-peer-pipe-"));
  owned.push({ directory });
  const file = join(directory, "heartbeat");
  expect(readHeartbeat(file)).toBe(0);
  writeFileSync(file, "");
  expect(readHeartbeat(file)).toBe(0);
  writeFileSync(file, "1");
  expect(readHeartbeat(file)).toBe(1);
});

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
test("malformed Qoder versions fail before launching a native app", async () => {
  let launched = false;
  await expect(connectPeerBridge({ id: "qoder-cn-desktop", version: "unknown", executable: "unused" }, AbortSignal.timeout(1000), () => { launched = true; throw new Error("Unexpected launch"); })).rejects.toEqual(new PeerBridgeError("version"));
  expect(launched).toBe(false);
});
test.each([
  { id: "qoder-cn-desktop", version: "0.6.9" },
  { id: "qoder-cn-desktop", version: "0.6.10" },
  { id: "qoder-cn-desktop", version: "0.6.10", problem: "login" },
  { id: "qoder-cn-desktop", version: "0.6.10", problem: "protocol" },
  { id: "qoder-cn-desktop", version: "0.6.10", problem: "changed" },
  { id: "trae-cn-desktop", version: "3.4.25" },
  { id: "trae-cn-desktop", version: "3.4.33" },
  { id: "trae-cn-desktop", version: "3.4.33", problem: "login" },
  { id: "trae-cn-desktop", version: "3.4.33", problem: "protocol" },
] as const)("$id $version $problem executes its serialized native bridge over a real isolated Electron pipe", async entryConfig => {
  const { id, version } = entryConfig, problem = "problem" in entryConfig ? entryConfig.problem : undefined;
  const directory = mkdtempSync(join(tmpdir(), "aibot-peer-pipe-")), profile = join(directory, "profile"), heartbeat = join(directory, "heartbeat");
  const page = join(directory, "resources/app/out/vs/code/electron-browser/workbench/workbench.html"); mkdirSync(dirname(page), { recursive: true }); writeFileSync(page, "<html><body>Owned native Desktop protocol fixture</body></html>");
  const module = join(directory, "resources/app/node_modules/@byted-icube/ai-modules-chat/dist/index.mjs"); mkdirSync(dirname(module), { recursive: true });
  writeFileSync(module, `const row={chat_session_id:'native',user_id:'fixture-owner',env:'local',title:'Original',workspace_path:'C:\\\\fixture',status:'finished'};const core={chatApi:{getSession:async()=>({code:0,data:row}),listSessions:async()=>({code:0,data:{items:[row,{...row,chat_session_id:'second',title:null,displayTitle:'Mapped'}],next_page_token:'next'}}),getMessages:async()=>({code:0,data:{items:[{message_id:'u',role:'user',content:'Original fixture',message_index:1}]}}),stopSession:async()=>({code:0})},refreshSession(){},createSession(){},readModelSelection(){},sendMessage(){},renameSession(){},deleteSession(){},projectApi:{listProjects(){}}};const stores={userStore:{currentUser:{get:()=>({userId:'fixture-owner',token:'private-fixture-token'})}},sessionStore:{sessionById:{get(){}}},streamStore:{contextBySessionId:{get(){}}},streamDomainService:{createUserMessage(){}}};export const __webpack_require__=(id)=>id===86523||id==='services'?{chatSessionService:core}:stores;__webpack_require__.m={services:(_m,t,r)=>r.d(t,{chatSessionService:()=>core}),stores:(_m,t,r)=>r.d(t,{userStore:()=>stores.userStore,sessionStore:()=>stores.sessionStore,streamStore:()=>stores.streamStore,streamDomainService:()=>stores.streamDomainService})};`);
  const preload = join(directory, "preload.cjs");
  writeFileSync(preload, `const {contextBridge,ipcRenderer}=require('electron');contextBridge.exposeInMainWorld('qoderDesktop',{getPlatformInfo:()=>Promise.resolve({application:{version:${JSON.stringify(version)}}}),getAuthState:()=>Promise.resolve({status:'signed-in',user:{id:'fixture-owner',token:'private-fixture-token'}}),applicationInvoke:(value)=>ipcRenderer.invoke('qoder',value),getCampaignStatus:()=>Promise.resolve({campaignPopupUrl:'https://campaign.qoder.com.cn/daily'}),openCampaignSurface:()=>Promise.resolve()});contextBridge.exposeInMainWorld('vscode',{ipcRenderer:{invoke:(channel)=>ipcRenderer.invoke('trae',channel)},context:{configuration:()=>({product:{appVersion:${JSON.stringify(version)}}})}});${version === "3.4.25" ? "contextBridge.exposeInMainWorld('_VSCODE_PRODUCT_JSON',{appVersion:'3.4.25'});" : ""}`);
  if (id === "qoder-cn-desktop" && problem === "login") writeFileSync(preload, readFileSync(preload, "utf8").replace("status:'signed-in'", "status:'signed-out'"));
  if (id === "qoder-cn-desktop" && problem === "protocol") writeFileSync(preload, readFileSync(preload, "utf8").replace("applicationInvoke:", "removedApplicationInvoke:"));
  if (id === "qoder-cn-desktop" && problem === "changed") writeFileSync(preload, readFileSync(preload, "utf8").replace("application:{version:\"0.6.10\"}", "application:{version:\"0.6.9\"}"));
  if (problem === "login") writeFileSync(module, readFileSync(module, "utf8").replace("userId:'fixture-owner'", "userId:''"));
  if (problem === "protocol") writeFileSync(module, readFileSync(module, "utf8").replace("renameSession(){}", "removedRenameSession(){}"));
  const main = join(directory, "main.cjs");
  writeFileSync(main, `const {app,BrowserWindow,ipcMain}=require('electron');const fs=require('node:fs');app.setPath('userData',${JSON.stringify(profile)});let tick=0;setInterval(()=>fs.writeFileSync(${JSON.stringify(heartbeat)},String(++tick)),100);ipcMain.handle('qoder',(_event,request)=>{let value;if(request.method==='system.describe')value={endpointId:'fixture-local',productId:'qoder-cn'};else if(request.method==='chatSessions.list')value={items:[{session:{authorityEndpointId:'fixture-local',sessionId:'native'},title:'Original',workingDirectory:'C:\\\\fixture',state:'ready',model:'original'},{session:{authorityEndpointId:'fixture-local',sessionId:'second'},displayTitle:'Mapped',state:'ready'}],nextCursor:'next'};else throw Error('Unexpected native method');return {ok:true,value}});ipcMain.handle('trae',()=>({status:200,data:{enable:true,checked_in:false,credits:50}}));app.whenReady().then(()=>{const win=new BrowserWindow({show:false,webPreferences:{preload:${JSON.stringify(preload)},contextIsolation:true}});win.loadFile(${JSON.stringify(page)});});`);
  if (id === "qoder-cn-desktop") writeFileSync(main, readFileSync(main, "utf8").replace("const win=new BrowserWindow", `let claimed=false;require('electron').session.defaultSession.protocol.interceptBufferProtocol('https',(request,callback)=>{const headers={'access-control-allow-origin':'https://campaign.qoder.com.cn','access-control-allow-headers':'content-type','access-control-allow-methods':'GET,POST,OPTIONS','access-control-expose-headers':'date','date':new Date().toUTCString()};if(request.url.startsWith('https://campaign.qoder.com.cn/'))return callback({mimeType:'text/html',headers,data:Buffer.from('<html><body>Owned activity fixture</body></html>')});if(!request.url.startsWith('https://openapi.qoder.com.cn/sash/api/v1/me/campaigns'))return callback({error:-10});if(request.method==='POST')claimed=true;const data=request.url.endsWith('/claim')?{benefit:{amount:100}}:{campaigns:[{campaignId:'daily',campaignKey:'daily_credits',claimStatus:claimed?'CLAIMED':'CLAIMABLE',actionType:'CLAIM_BENEFIT',benefit:{kind:'CREDITS',amount:100}}]};callback({mimeType:'application/json',headers,data:Buffer.from(JSON.stringify({code:0,data}))})});const win=new BrowserWindow`));
  const entry: { directory: string; child?: ChildProcess } = { directory }; owned.push(entry);
  const env: NodeJS.ProcessEnv = { ...process.env, APPDATA: join(directory, "home"), LOCALAPPDATA: join(directory, "home"), USERPROFILE: join(directory, "home"), HOME: join(directory, "home") }; delete env.ELECTRON_RUN_AS_NODE; delete env.NODE_OPTIONS;
  const connected = connectPeerBridge({ id, version, executable: join(directory, "fixture.exe") }, AbortSignal.timeout(45000), () => {
    const child = launchWorkBuddyPipe(createRequire(import.meta.url)("electron") as string, [main, "--remote-debugging-pipe"], env); entry.child = child; return { child, pageUrl: pathToFileURL(page).href };
  });
  if (problem) { await expect(connected).rejects.toMatchObject({ problem }); return; }
  const value = await connected;
  expect(value.identity.account).toBe("fixture-owner"); const listed = await value.bridge.request<any>("list", { limit: 20 }, AbortSignal.timeout(8000)); expect(listed.threads[0].title).toBe("Original"); expect(listed.nextCursor).toBe("next"); expect(JSON.stringify(listed)).not.toContain("private-fixture-token");
  expect(listed.threads[1].title).toBeFalsy();
  enableDesktopTitles(id);
  const mapped = await value.bridge.request<any>("list", { limit: 20 }, AbortSignal.timeout(8000));
  expect(mapped.threads).toMatchObject([{ title: "Original" }, { id: listed.threads[1].id, title: "Mapped" }]);
  expect(mapped.threads[1]).not.toHaveProperty("displayTitle");
  if (id === "qoder-cn-desktop") {
    const status = await value.bridge.request<any>("checkin-status", {}, AbortSignal.timeout(20000)); expect(status.campaigns[0].claimStatus).toBe("CLAIMABLE"); expect(status.date).toBeTruthy();
    expect(await value.bridge.request("checkin-claim", { campaignId: "daily" }, AbortSignal.timeout(20000))).toMatchObject({ confirmed: true });
    expect((await value.bridge.request<any>("checkin-status", {}, AbortSignal.timeout(20000))).campaigns[0].claimStatus).toBe("CLAIMED");
  }
  value.bridge.disconnect(); await expect(value.bridge.request("list", {}, AbortSignal.timeout(2000))).rejects.toThrow("offline"); await value.bridge.reconnect(AbortSignal.timeout(8000));
  let before = 0;
  await expect.poll(() => (before = readHeartbeat(heartbeat)), { timeout: 3000 }).toBeGreaterThan(0);
  value.bridge.dispose();
  await expect.poll(() => readHeartbeat(heartbeat), { timeout: 3000 }).toBeGreaterThan(before + 2);
  expect(entry.child?.exitCode).toBeNull();
}, 60000);

test.each(["1.11.0", "1.12.0"])("OfficeAce probes %s and keeps the logged-in window open on disconnect", async version => {
  const source = { id: "officeace-desktop", version, executable: "fixture" } as const;
  const signal = AbortSignal.timeout(30000);
  await expect(connectPeerBridge({ ...source, version: "1.10.9" }, signal, () => { throw new Error("unexpected launch"); })).rejects.toMatchObject({ problem: "version" });
  const directory = mkdtempSync(join(tmpdir(), "aibot-peer-pipe-"));
  const entry: typeof owned[number] = { directory }; owned.push(entry);
  const main = join(directory, "main.cjs"), preload = join(directory, "preload.cjs");
  writeFileSync(preload, 'require("electron").contextBridge.exposeInMainWorld("desktopBridge",{platform:"win32",invoke(){}})');
  writeFileSync(main, `
    const {app,BrowserWindow}=require("electron");
    app.setPath("userData",${JSON.stringify(join(directory, "profile"))});
    app.whenReady().then(()=>{
      const win=new BrowserWindow({show:false,webPreferences:{preload:${JSON.stringify(preload)}}});
      const server=require("node:http").createServer((req,res)=>{
        if(req.url==="/"){res.setHeader("Content-Type","text/html"); res.end("<title>OfficeAce fixture</title>");return;}
        res.setHeader("Content-Type","application/json");
        if(req.url==="/api/islogin")res.end(JSON.stringify({islogin:true,userId:"fixture",sessionId:"do-not-export"}));
        else if(req.url==="/api/threads")res.end(JSON.stringify({threads:[{id:"t1",createdBy:"fixture",title:"My chat"},{id:"t2",createdBy:"fixture",displayTitle:"Mapped"}]}));
        else {res.statusCode=404;res.end("{}");}
      }).listen(0,"127.0.0.1",()=>win.loadURL("http://127.0.0.1:"+server.address().port+"/"));
    });`);
  const env: NodeJS.ProcessEnv = { ...process.env, APPDATA: directory, LOCALAPPDATA: directory, USERPROFILE: directory, HOME: directory };
  delete env.ELECTRON_RUN_AS_NODE; delete env.NODE_OPTIONS;
  const { identity, bridge } = await connectPeerBridge(source, signal, () => {
    const child = launchWorkBuddyPipe(createRequire(import.meta.url)("electron") as string, [main, "--remote-debugging-pipe"], env);
    entry.child = child; return { child, pageUrl: "dynamic" };
  });
  try {
    expect(identity).toEqual({ account: "fixture", version });
    expect(await bridge.request("list", {}, signal)).toMatchObject({ threads: [{ id: "t1", title: "My chat" }, { id: "t2", title: "" }] });
    enableDesktopTitles(source.id);
    expect(await bridge.request("list", {}, signal)).toMatchObject({ threads: [{ id: "t1", title: "My chat" }, { id: "t2", title: "Mapped" }] });
    bridge.disconnect();
    await expect(bridge.request("list", {}, signal)).rejects.toThrow("offline");
    expect(entry.child?.exitCode).toBeNull();
  } finally { bridge.dispose(); }
}, 45000);
