import { createHash } from "node:crypto";
import { readFileSync,readdirSync,statSync } from "node:fs";
import { isAbsolute,join } from "node:path";
import { zstdDecompressSync } from "node:zlib";
import { mappedSessionTitle } from "./native-session-title.ts";

const maxGeneration = 4;
const fileLimit=32*1024*1024;
type Row=Record<string,any>;
function selectedFile(directory:string) {
  const entries=readdirSync(directory,{withFileTypes:true}).flatMap(item=>{
    const match=/^session(?:\.v([1-9]\d*))?\.jsonl(?:\.zstd)?$/.exec(item.name);
    if(!match || !item.isFile()) return [];
    return [{file:join(directory,item.name),generation:Number(match[1] ?? 0)}];
  }).sort((a,b)=>b.generation-a.generation || statSync(b.file).mtimeMs-statSync(a.file).mtimeMs);
  if(entries[0]?.generation>maxGeneration) throw Object.assign(new Error("Unknown DSH generation."),{code:"unsupported-version"});
  return entries[0];
}

// DSH appends independent batches. Node 24.16 and 24.22 handle partial frames
// differently, so decode only whole frames (RFC 8878 §3.1).
function zstdFrameBytes(data:Buffer) {
  if(data.length<4){
    if(data.equals(Buffer.from("28b52ffd","hex").subarray(0,data.length))) return 0;
    throw new Error("Invalid DSH compressed frame.");
  }
  const magic=data.readUInt32LE(0);
  if(magic>=0x184d2a50 && magic<=0x184d2a5f) return data.length<8 ? 0 : 8+data.readUInt32LE(4);
  if(magic!==0xfd2fb528) throw new Error("Invalid DSH compressed frame.");
  if(data.length<5) return 0;
  const flags=data[4], single=!!(flags&32);
  if(flags&8) throw new Error("Invalid DSH frame descriptor.");
  const dictionaryBytes=[0,1,2,4][flags&3];
  const sizeBytes=[single ? 1 : 0,2,4,8][flags>>>6];
  let pos=5+(single ? 0 : 1)+dictionaryBytes+sizeBytes;
  while(pos+3<=data.length){
    const block=data.readUIntLE(pos,3), type=(block>>>1)&3, size=block>>>3;
    if(type===3 || size>128*1024) throw new Error("Invalid DSH compressed block.");
    pos+=3+(type===1 ? 1 : size);
    if(block&1) return pos+(flags&4 ? 4 : 0);
  }
  return 0;
}

function lines(file:string,budget:{bytes:number}) {
  let data=readFileSync(file);
  const chunks:Buffer[]=[];
  let decoded=0;
  if(file.endsWith(".zstd")){
    while(data.length){
      const room=fileLimit-decoded;
      if(room<=0 || chunks.length>100001) throw new Error("DSH decompression budget exceeded.");
      const size=zstdFrameBytes(data);
      if(!size || size>data.length) break;
      const chunk=zstdDecompressSync(data.subarray(0,size),{maxOutputLength:room});
      chunks.push(chunk);
      decoded+=chunk.length;
      data=data.subarray(size);
    }
    data=Buffer.concat(chunks);
  }
  budget.bytes+=data.length;
  if(data.length>fileLimit || budget.bytes>64*1024*1024) throw new Error("DSH query exceeded the byte budget.");
  const rows:Row[]=[];
  for(let pos=0;pos<data.length;){
    const next=data.indexOf(10,pos);
    if(next<0) break;
    const text=data.toString("utf8",pos,next);
    pos=next+1;
    if(!text.trim()) continue;
    const row=JSON.parse(text);
    if(!row || typeof row!=="object" || rows.length>=100001) throw new Error("Invalid DSH record.");
    rows.push(row);
  }
  return rows;
}

function messageText(content:unknown) {
  return typeof content==="string" ? content : Array.isArray(content) ?
    content.filter(part=>part?.type==="text" && typeof part.text==="string").map(part=>part.text).join("\n") : "";
}

export async function readDshLog(directory:string,id:string,budget={bytes:0},titleFields?:readonly string[]) {
  const candidate=selectedFile(directory);
  if(!candidate) return;
  const before=statSync(candidate.file);
  if(before.size>fileLimit || budget.bytes+before.size>64*1024*1024) throw new Error("DSH query exceeded the byte budget.");
  const [header,...events]=lines(candidate.file,budget);
  const after=statSync(candidate.file);
  if(before.mtimeMs!==after.mtimeMs || before.size!==after.size || header?.id!==id) throw new Error("DSH transcript changed during read.");
  const version=header.version ?? header.formatVersion ?? candidate.generation;
  if(!Number.isInteger(version) || version<0 || version>maxGeneration) throw Object.assign(new Error("Unsupported DSH format."),{code:"unsupported-version"});
  if(header.origin==="subagent" || header.delegationDepth>0 || typeof header.cwd!=="string" || !isAbsolute(header.cwd)) return;
  let title="", fallback="", model:string|undefined, tokens=0;
  const messages:Array<{id:string;role:string;text:string}>=[];
  for(const [index,event] of events.entries()){
    const data=event.data ?? event;
    if(event.type==="session/title"){
      const value=mappedSessionTitle(data,titleFields) ?? data.title;
      if(typeof value!=="string") continue;
      if(data.fallback || data.source==="fallback") fallback=value; else title=value;
      continue;
    }
    if(event.type==="model/selection" && typeof data.provider==="string" && typeof data.model==="string" && data.provider && data.model) model=data.provider+"/"+data.model;
    if(!["user/message","assistant/message","tool/message","message","tool/result"].includes(event.type)) continue;
    const msg=data.message ?? data, role=msg.role ?? event.type.split("/")[0];
    if(!["user","assistant","tool"].includes(role)) continue;
    const source=msg.source ?? data.source ?? event.source;
    if(role==="user" && source && source.kind!=="user") continue;
    const text=messageText(msg.content);
    if(!text) continue;
    if(role==="user" && !fallback) fallback=text;
    if(role==="assistant" && Number.isSafeInteger(msg.usage?.totalTokens)) tokens+=msg.usage.totalTokens;
    messages.push({id:String(event.seq ?? index),role,text});
  }
  const thread={id,cwd:header.cwd,title:(title||fallback||id).slice(0,500),model,status:"notLoaded",ephemeral:false,
    updatedAt:events.at(-1)?.time ?? header.createdAt,...(tokens ? {tokens} : {})};
  const turns=[];
  for(const {id:seq,role,text} of messages.reverse()){
    for(let start=0;start<text.length;start+=4000) turns.push({id:seq+":"+start,messages:[{role,text:text.slice(start,start+4000)}]});
  }
  const revision=createHash("sha256").update(JSON.stringify([candidate.file,before.size,before.mtimeMs,header])).digest("hex");
  return {thread,turns,revision};
}
