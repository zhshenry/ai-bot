import { afterEach, expect, test, vi } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { DatabaseSync } from "node:sqlite";
import { constants, zstdCompressSync } from "node:zlib";
import { EventEmitter } from "node:events";
import { readDshLog } from "../../dsh-session-transcript.ts";
import { readHermesHistory } from "../../hermes-conversations.ts";
import { nativeAppVersion } from "../../native-apps.ts";
import { prepareNativeLaunch } from "./native-launch.ts";
import { hermesPermission, hermesDecision } from "./hermes-dialect.ts";
import { deepseekSupport } from "./deepseek.ts";
import { piCatalogFromFrame } from "../pi-catalog.ts";
import { piTurnArgs } from "../pi-session.ts";
import type { SendTurnInput } from "../../contracts.ts";
vi.hoisted(()=>vi.resetModules());
vi.mock("../../connector-packages/adapter.ts",()=>({hasAdapter:()=>true,runAdapter:(_id:string,_kind:string,{tokens}:{tokens:string[]})=>tokens.includes("qodercn") ? tokens.at(-1):null}));
vi.mock("../../desktop-apps/connector.ts",()=>({localConnectorAllows:()=>true}));

const roots:string[]=[];
function root(){
  const dir=mkdtempSync(join(tmpdir(),"aibot-native-bridge-"));
  roots.push(dir); return dir;
}
afterEach(()=>{for(const dir of roots.splice(0)) rmSync(dir,{recursive:true,force:true});});

test("Qoder CN canonical banner remains compatible with the installed mapping",()=>{
  expect(nativeAppVersion("qoderCnAgent","qoderclicn","qoderclicn 1.2.0")).toBe("1.2.0");
});

test("Qoder system files are private to one process, CodeBuddy passes only short prefaces",()=>{
  const turn={system:"Session rules",ephemeral:true} as SendTurnInput;
  const launch=prepareNativeLaunch("qoderCnAgent",turn);
  const child=new EventEmitter();
  const args=launch.start((args)=>({child,args})).args;
  expect(args[0]).toBe("--append-system-prompt-file");
  expect(readFileSync(args[1],"utf8")).toBe(turn.system);
  expect(launch.system).toBe(turn.system);
  child.emit("close");
  expect(existsSync(args[1])).toBe(false);
  expect(prepareNativeLaunch("workbuddyCodeAgent",turn).start(args=>({child,args})).args).toEqual(["--append-system-prompt",turn.system]);
  expect(prepareNativeLaunch("workbuddyCodeAgent",{...turn,system:"x".repeat(18000)}).system).toBeUndefined();
});

test("DSH temporary probes isolate logs, discard inherited permissions and migrate only advertised models",()=>{
  const env:NodeJS.ProcessEnv={DSH_PERMISSION_MODE:"danger-full-access"};
  deepseekSupport.transformEnv?.(env,{cli:"dsh",fullAuto:false},"deepseek",{});
  expect(env.DSH_PERMISSION_MODE).toBeUndefined();
  const launch=prepareNativeLaunch("deepseekAgent",{ephemeral:true,approvalMode:"ask",system:"Local rules"} as SendTurnInput);
  const child=new EventEmitter();
  const argv=launch.start(args=>({child,args})).args;
  const path=argv[argv.indexOf("--patch")+1];
  const patches=JSON.parse(readFileSync(path,"utf8"));
  expect(patches).toEqual(expect.arrayContaining([expect.objectContaining({id:"session-persistence-jsonl"}),{id:"session-query-sqlite",disabled:true}]));
  child.emit("close");
  expect(existsSync(path)).toBe(false);
  expect(deepseekSupport.models.default).toBe("deepseek-official/deepseek-flash");
  expect(deepseekSupport.resolveTurnModel?.("deepseek-official/deepseek-v4-flash",{},deepseekSupport.models)).toBe('["deepseek-official","deepseek-flash"]');
});

test("DSH prefers supported current generation, concatenates zstd frames and excludes injected rows",async()=>{
  const dir=join(root(),"project","sess");
  mkdirSync(dir,{recursive:true});
  const bytes=(data:unknown)=>zstdCompressSync(Buffer.from(JSON.stringify(data)+"\n"));
  const rows=[{id:"sess",cwd:root(),createdAt:20,formatVersion:4},
    {type:"session/title",title:"Title"},
    {type:"message",message:{role:"user",source:{kind:"context"},content:"private"}},
    {type:"message",message:{role:"user",source:{kind:"user"},content:[{type:"text",text:"user"}]}},
    {type:"message",message:{role:"assistant",content:"answer"}}];
  writeFileSync(join(dir,"session.v4.jsonl.zstd"),Buffer.concat([...rows.map(bytes),bytes({partial:true}).subarray(0,11)]));
  writeFileSync(join(dir,"session.v2.jsonl"),"bad");
  const result=await readDshLog(dir,"sess");
  expect(result?.thread.title).toBe("Title");
  expect(result?.turns.map(turn=>turn.messages[0]?.text)).toEqual(["answer","user"]);
});

test("DSH commits complete zstd batches only, even when an unfinished checksum follows a whole row",async()=>{
  const dir=root(), file=join(dir,"session.v4.jsonl.zstd");
  const header=zstdCompressSync(Buffer.from(JSON.stringify({id:"sess",cwd:dir})+"\n"));
  const title=zstdCompressSync(Buffer.from('{"type":"session/title","title":"Updated"}\n'),{params:{[constants.ZSTD_c_checksumFlag]:1}});
  for(const size of [1,5,8,11,title.length-1,title.length]){
    writeFileSync(file,Buffer.concat([header,title.subarray(0,size)]));
    expect((await readDshLog(dir,"sess"))?.thread.title).toBe(size===title.length ? "Updated":"sess");
  }
  title[title.length-1]^=1;
  for(const bad of [title,Buffer.from("bad"),Buffer.from("28b52ffd2000070000","hex")]){
    writeFileSync(file,Buffer.concat([header,bad]));
    await expect(readDshLog(dir,"sess")).rejects.toThrow();
  }
});

test("DSH counts every complete zstd batch towards the decompressed query budget",async()=>{
  const dir=root(), file=join(dir,"session.v4.jsonl.zstd");
  const header=zstdCompressSync(Buffer.from(JSON.stringify({id:"sess",cwd:dir})+"\n"));
  const large=zstdCompressSync(Buffer.from(" ".repeat(256*1024)+"\n"));
  writeFileSync(file,Buffer.concat([header,large]));
  await expect(readDshLog(dir,"sess",{bytes:64*1024*1024-1024})).rejects.toThrow("byte budget");
  expect((await readDshLog(dir,"sess"))?.thread.id).toBe("sess");
});

test("Hermes reconstructs command context and guards decisions across modes",()=>{
  const params={toolCall:{kind:"execute",content:[{type:"content",content:{type:"text",text:"$ echo hello"}}]}};
  expect(hermesPermission(params).toolCall.rawInput).toEqual({command:"echo hello"});
  for(const toolCallId of ["clarify-13","model-confirm-1"]) expect(hermesDecision({toolCallId},{})).toBe(true);
});

test("Hermes reads profile SQLite in read-only mode with compressed chains and no hidden sessions",()=>{
  const path=root(), db=new DatabaseSync(join(path,"state.db"));
  db.exec("CREATE TABLE sessions(id TEXT,cwd TEXT,title TEXT,started_at INTEGER,parent_session_id TEXT,end_reason TEXT,source TEXT,hidden INTEGER, archived INTEGER);CREATE TABLE messages(id INTEGER PRIMARY KEY,session_id TEXT,role TEXT,content TEXT);");
  const add=db.prepare("INSERT INTO sessions VALUES(?,?,?,?,?,?,?,?,?)");
  add.run("a",path,"One",1,null,"compression","cli",0,0);
  add.run("b",path,"Two",2,"a",null,"cli",0,0);
  add.run("c",path,"Hidden",3,null,null,"cli",1,0);
  db.exec("INSERT INTO messages VALUES(1,'a','user','first'),(2,'b','assistant','second')");
  db.close();
  const before=readFileSync(join(path,"state.db"));
  const signal=new AbortController().signal;
  expect(readHermesHistory(path,{action:"list",application:"hermes"},signal)?.threads?.map(t=>t.id)).toEqual(["b"]);
  expect(readHermesHistory(path,{action:"read",threadId:"b",application:"hermes"},signal)?.turns?.map(t=>t.messages[0]?.text)).toEqual(["second","first"]);
  expect(readFileSync(join(path,"state.db"))).toEqual(before);
});

test("Pi native one-shot leaves no session directory and models honor independent reasoning support",()=>{
  const dir=join(root(),"session");
  expect(piTurnArgs(dir,true)).toEqual(["--mode","rpc","--no-session"]);
  expect(existsSync(dir)).toBe(false);
  const catalog=piCatalogFromFrame({type:"response",command:"get_available_models",success:true,data:{models:[
    {provider:"p",id:"one",reasoning:true,thinkingLevelMap:{low:"minimal",high:"high"}},
    {provider:"p",id:"two",reasoning:false},
  ]}},"");
  expect(catalog?.options[0]).toMatchObject({effortLevels:["low","high"]});
  expect(catalog?.options[1]).toMatchObject({effortLevels:[]});
});
