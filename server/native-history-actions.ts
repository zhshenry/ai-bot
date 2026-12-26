import { createInterface } from "node:readline";
import { dirname } from "node:path";
import { statSync } from "node:fs";
import type { NativeConversation, NativeConversationQuery } from "./native-conversations.ts";
import { readNativeFiles } from "./native-conversation-files.ts";
import { assertPiSessionIdle } from "./pi-session-occupancy.ts";
import { killCliTree, spawnCli } from "./procs.ts";

type Action = "rename" | "fork" | "compact";
export function nativeHistoryActions(id:string): readonly Action[] {
  switch (id) {
    case "pi": return ["fork","rename","compact"];
    case "codex": case "codex-desktop": case "hermes": case "grok": case "workbuddy-code": return ["fork","compact"];
    case "claude": case "claude-desktop": return ["fork","rename"];
    case "trae-cn": return ["fork"];
    default: return [];
  }
}

// Only trusted host calls can attach an edit. JSON transcript queries cannot supply this symbol.
export const acpEdit=Symbol("acpEdit");
export type AcpHistoryQuery = NativeConversationQuery & { [acpEdit]?: {
  action:"fork"|"compact"; assertCurrent(thread:NativeConversation):void;
} };

export async function managePiHistory(cli:string,env:NodeJS.ProcessEnv,home:string,thread:NativeConversation,
  action:Action,title:string|undefined,signal:AbortSignal,assertCurrent:()=>void) {
  if(action==="rename" && (!title?.trim() || title.length>200 || [...title].some(ch=>ch.charCodeAt(0)<32))) throw new Error("Invalid title.");
  const threadId=thread.id;
  const args=["--mode","rpc","--no-tools","--no-mcp","--session-dir",dirname(threadId),
    action==="fork"?"--fork":"--session",threadId];
  await assertPiSessionIdle(cli,env,signal);
  const initial=statSync(threadId);
  assertCurrent();
  const child=spawnCli(cli,args,{cwd:thread.cwd,env,stdio:["pipe","pipe","pipe"]});
  const lines=createInterface({input:child.stdout,crlfDelay:Infinity});
  const io=lines[Symbol.asyncIterator]();
  const abort=()=>lines.close();
  signal.addEventListener("abort",abort,{once:true});
  const timer=setTimeout(abort,45000);
  child.stderr.resume();
  child.on("error",abort);
  child.stdin.on("error",abort);
  const request=async (type:string,fields:Record<string,string>={})=>{
    assertCurrent();
    child.stdin.write(JSON.stringify({type,...fields})+"\n");
    let bytes=0;
    for(;;){
      const entry=await io.next();
      if(entry.done || (bytes+=Buffer.byteLength(entry.value))>8*1024*1024) throw new Error("Pi did not confirm the history request.");
      const data=JSON.parse(entry.value);
      if(data.type==="extension_ui_request"){
        child.stdin.write(JSON.stringify({type:"extension_ui_response",id:data.id,cancelled:true})+"\n");
        continue;
      }
      if(data.type!=="response" || data.command!==type) continue;
      if(data.success!==true){
        if(type==="compact" && /nothing to compact|too (?:small|short)|already compacted/i.test(data.error)) return {skipped:true};
        throw new Error("Pi refused the history request.");
      }
      return data.data;
    }
  };
  try {
    const state=await request("get_state");
    const file=state?.sessionFile;
    if(!file || state.isStreaming || state.isCompacting || (file===threadId)===(action==="fork")) throw new Error("Pi session mismatch or busy.");
    const check=(id:string)=>readNativeFiles("piAgent",home,{application:"pi",action:"inspect",threadId:id},signal).thread;
    const active=check(file);
    if(active?.cwd!==thread.cwd || active.model!==thread.model) throw new Error("Unexpected Pi project or model.");
    assertCurrent();
    if(action==="fork"){
      const after=statSync(threadId);
      if(initial.size!==after.size || initial.mtimeMs!==after.mtimeMs) throw new Error("Pi source changed while forking.");
      return {status:"forked",threadId:file as string};
    }
    if(action==="compact") {
      const data=await request("compact");
      return {status:data?.skipped?"skipped":"compacted",threadId};
    }
    await request("set_session_name",{name:title!.trim()});
    const updated=check(threadId);
    if(updated?.title!==title!.trim()) throw new Error("Unverified Pi rename.");
    return {status:"renamed",threadId,updated};
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort",abort);
    lines.close();
    child.stdin.end();
    await killCliTree(child);
  }
}
