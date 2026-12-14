import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export function dshHistoryFixture() {
  const home = mkdtempSync(join(tmpdir(), "dsh-history-")), modules = join(home, "node_modules", "@deepseek-ai");
  mkdirSync(join(home, "sessions"), { recursive: true });
  const library = (name: string, code: string) => {
    const directory = join(modules, name); mkdirSync(join(directory, "lib"), { recursive: true });
    writeFileSync(join(directory, "package.json"), JSON.stringify({ type: "module", version: "0.3.0-rc.1", exports: "./lib/index.js" }));
    writeFileSync(join(directory, "lib", "index.js"), code);
    return directory;
  };
  const cliDir = library("dsh", "export {};");
  const cli = join(cliDir, "lib", "bin.js");
  writeFileSync(cli, '#!/usr/bin/env node\nif(process.argv.includes("--dump-config"))console.log(`- name: "@deepseek-ai/dsh-session-persistence-jsonl"\n  config:\n    root: !!js dshHomePath(\'sessions\')\n`);else if(process.argv.includes("--version"))console.log("dsh 0.3.0-rc.1-fixture");else if(process.env.FAKE_NATIVE_STORE)await import(' + JSON.stringify(new URL("./fake-native-conversations.ts", import.meta.url).href) + ');else process.exit(2);');
  chmodSync(cli, 0o755);
  const file = join(home, "sessions", "fixture.json");
  const state: { revision: string; outside?: string; threads: Array<{ header: Record<string, unknown>; events: any[] }> } = { revision: "original", threads: [{
    header: { version: 4, id: "dsh-original", cwd: home, createdAt: 1 }, events: [
      { type: "model/selection", data: { provider: "original-provider", model: "original-model" }, seq: 0, time: 1 },
      { type: "session/title", data: { title: "Renamed DSH chat" }, seq: 1, time: 2 },
      { type: "user/message", data: { role: "user", content: [{ type: "text", text: "Read this original prompt" }] }, seq: 2, time: 3 },
      { type: "assistant/message", data: { message: { role: "assistant", content: [{ type: "reasoning", text: "PRIVATE REASONING" }, { type: "text", text: "Original reply" }] } }, seq: 3, time: 4 },
    ],
  }] };
  const save = () => writeFileSync(file, JSON.stringify(state)); save();
  library("cordis", 'export class Context { fiber={dispose:async()=>{}} }');
  const persistence = library("dsh-session-persistence-jsonl", `import {readFileSync,statSync}from'node:fs';import{join}from'node:path';
export class JsonlSessionPersistence{constructor(ctx,config){this.root=config.root;} data(){return JSON.parse(readFileSync(join(this.root,'fixture.json'),'utf8'));} snapshot(t){const data=this.data(),path=data.outside||join(this.root,'fixture.json');return{header:t.header,revision:data.revision,sizeBytes:statSync(path).size,location:{path}};} async list(){return this.data().threads.map(t=>this.snapshot(t));} async stat(id){const t=this.data().threads.find(t=>t.header.id===id);return t?this.snapshot(t):undefined;} async open(id,access){if(access!=='read')throw Error('Write denied');const t=this.data().threads.find(t=>t.header.id===id);if(!t)throw Error('Unknown session');return{header:t.header,read:async()=>({events:t.events}),close:async()=>{}};}}`);
  library("dsh-session", 'export const SESSION_FORMAT_VERSION=4;export function deriveEventMessage(e){return e.type==="user/message"?e.data:e.type==="assistant/message"?e.data.message:null;}');
  library("dsh-session-store", 'export function foldSurface(events){return{nodes:events.map((e,i)=>i),projectedMessages:new Map()};}');
  library("dsh-agent", 'export const modelSelectionProjectionDefinition={init:()=>({pending:null,lastUsed:null}),apply:(s,e)=>e.type==="model/selection"?{...s,pending:e.data}:s};');
  library("dsh-session-title", 'export function foldSessionTitle(events){return events.findLast(e=>e.type==="session/title")?.data;}');
  const catalog = library("dsh-session-format-catalog", "export const currentSessionMessageProjections=[];");
  const catalogPackage = join(catalog, "package.json"), config = JSON.parse(readFileSync(catalogPackage, "utf8"));
  config.exports = { "./message-projections": "./lib/index.js" }; writeFileSync(catalogPackage, JSON.stringify(config));
  return { home, cli, file, state, save, persistence, environment: { HOME: home, USERPROFILE: home, DSH_HOME: home } };
}
