import {createHash} from "node:crypto";
import {rmSync} from "node:fs";
import type {SendTurnInput} from "../contracts.ts";
import {boxAudienceKey,killCliTree,type spawnCli} from "../procs.ts";

type Child=ReturnType<typeof spawnCli>;
type Entry={child:Child;directory:string;key:string;release:()=>void};

export function piProcessKey(turn:SendTurnInput,cli:string,env:NodeJS.ProcessEnv) {
  if(!turn.botId || turn.guestConfined) return "";
  return createHash("sha256").update(JSON.stringify([turn.botId,cli,env,turn.cwd,boxAudienceKey(turn.cwd ?? process.cwd()),
    turn.system,turn.model,turn.effort,turn.approvalModeNow?.()??turn.approvalMode])).digest("hex");
}

export async function closePiProcess(child:Child,directory:string){
  try{child.stdin.end();}catch{}
  if(!await killCliTree(child)) throw new Error("Pi process termination could not be confirmed");
  try{rmSync(directory,{recursive:true,force:true});}catch{}
}

export class PiTransient {
  private idle?:Entry;

  take(key:string){
    const entry=this.idle;
    if(!entry || !key || entry.key!==key) return;
    entry.release();
    if(entry.child.exitCode!==null || entry.child.signalCode!==null || !entry.child.stdin.writable){
      void closePiProcess(entry.child,entry.directory).catch(()=>{});
      return;
    }
    return entry;
  }

  park(child:Child,directory:string,key:string) {
    if(!key || this.idle || !child.stdin.writable || child.exitCode!==null || child.signalCode!==null) return false;
    const retire=()=>{ void this.dispose().catch(()=>{}); };
    const timer=setTimeout(retire,60000);
    timer.unref();
    child.once("close",retire);
    child.once("error",retire);
    child.stdout.once("data",retire);
    child.stdin.once("error",retire);
    this.idle={child,directory,key,release:()=>{
      this.idle=undefined;
      clearTimeout(timer);
      child.off("close",retire);
      child.off("error",retire);
      child.stdout.off("data",retire);
      child.stdin.off("error",retire);
    }};
    return true;
  }

  async dispose(){
    const entry=this.idle;
    if(!entry) return;
    entry.release();
    await closePiProcess(entry.child,entry.directory);
  }
}
