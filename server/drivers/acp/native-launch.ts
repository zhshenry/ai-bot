import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, isAbsolute } from "node:path";
import { pathToFileURL } from "node:url";
import type { EventEmitter } from "node:events";
import { resolveCliSpawn } from "../../env-path.ts";
import type { AcpSession } from "./turn-state.ts";
import type { SendTurnInput } from "../../contracts.ts";

type Context=Pick<SendTurnInput,"system"|"ephemeral"|"approvalMode"|"guestConfined">;
function localReviewer(entry?:string) {
  if(!entry || !isAbsolute(entry)) return;
  try { return pathToFileURL(createRequire(entry).resolve("@deepseek-ai/dsh-experimental-auto-review")).href; }
  catch { return; }
}

function dshOverlay(dir:string,turn:Context,entry?:string) {
  const patches:unknown[]=[];
  if (turn.ephemeral) patches.push({id:"session-persistence-jsonl",config:{root:join(dir,"sessions")}}, {id:"session-query-sqlite",disabled:true});
  const reviewer=turn.approvalMode==="auto" && !turn.guestConfined && localReviewer(entry);
  if (reviewer) patches.push({name:reviewer,id:"aibot-review"});
  const preset=turn.guestConfined ? "read-only" : turn.approvalMode==="full" ? "danger-full-access" : reviewer ? "auto" : "workspace-write";
  const file=join(dir,"delegation.mjs");
  writeFileSync(file,[
    'export const name="aibot-delegation";',
    'export const inject={required:["systemPrompt"],optional:["permissionPresets"]};',
    'export function apply(ctx){',
    'const text='+JSON.stringify(turn.system ?? "")+';',
    'if(text)ctx.systemPrompt.section({name:"aibot-instructions",order:900,text,interpolate:false});',
    'ctx.on("agent/created",({agent})=>{',
    'const session=agent.session;if(session.header?.origin==="subagent" || session.header?.delegationDepth>0)return;',
    'const presets=ctx.permissionPresets;let mode='+JSON.stringify(preset)+';',
    'if(mode==="auto" && !presets?.names?.includes("auto"))mode="workspace-write";',
    'if(presets && mode!=="read-only"){presets.set(session,mode);if(presets.current(session)!==mode)throw Error("DSH permission policy mismatch");return;}',
    'session.append("sandbox/mode",{mode});session.append("approval/policy",{policy:mode==="danger-full-access"?"never":"ask"});',
    '});}',
  ].join("\n"),{mode:0o600});
  patches.push({id:"aibot-delegation",name:pathToFileURL(file).href});
  const path=join(dir,"launch.patch.json");
  writeFileSync(path,JSON.stringify(patches),{mode:0o600});
  return ["--patch",path];
}

export function prepareNativeLaunch(kind:string,turn:Context,entry?:string,env?:NodeJS.ProcessEnv){
  const dsh=kind==="deepseekAgent";
  if(dsh && entry && turn.approvalMode==="auto") {
    const launch=resolveCliSpawn(entry,[],env);
    entry=launch.args.find(arg=>isAbsolute(arg) && /\.[cm]?js$/i.test(arg)) ?? launch.command;
  }
  const codebuddy=kind==="workbuddyCodeAgent" && turn.ephemeral && turn.system && turn.system.length<4096 && !turn.system.includes("\0");
  const qoder=kind==="qoderCnAgent" && turn.ephemeral && turn.system;
  const system=dsh || qoder || codebuddy ? turn.system : undefined;
  const fingerprint=dsh || system ? createHash("sha256").update(JSON.stringify([system,turn.ephemeral,turn.guestConfined,turn.approvalMode])).digest("hex") : null;
  return {system,fingerprint,start<T extends {child:EventEmitter}>(spawn:(args:string[],rw:string[])=>T):T {
    if (!dsh && !qoder) return spawn(codebuddy && system ? ["--append-system-prompt",system] : [],[]);
    const dir=mkdtempSync(join(tmpdir(),"aibot-native-"));
    const cleanup=()=>{try{rmSync(dir,{recursive:true,force:true,maxRetries:2});}catch{}};
    try{
      const path=join(dir,"instructions.md");
      if(qoder && system) writeFileSync(path,system,{mode:0o600});
      const result=spawn(dsh ? dshOverlay(dir,turn,entry) : ["--append-system-prompt-file",path],[dir]);
      result.child.once("close",cleanup);
      result.child.once("error",cleanup);
      return result;
    }catch(error){ cleanup(); throw error; }
  }};
}

export async function resetNativeTurn(session:AcpSession|undefined,contract:string,key:string){
  if (!session || session.current || session.dead || session.closing || !session.sessionId ||
      session.contractKey!==contract || session.sessionKey!==key || !session.initResult?.agentCapabilities?.sessionCapabilities?.close) return false;
  try {
    await session.host.request(null,"session/close",{sessionId:session.sessionId},5000);
  }catch{return false;}
  session.sessionId=null;
  session.sessionConfigResult=null;
  session.appliedConfig.clear();
  session.commands=undefined;
  session.nativeDefaultModel=undefined;
  return true;
}

export function cleanDshEnv(env:NodeJS.ProcessEnv) {
  for(const key of Object.keys(env)) if(/^DSH_PERMISSION_MODE$/i.test(key) || !/^[A-Za-z_]\w*$/.test(key)) delete env[key];
  return env;
}
