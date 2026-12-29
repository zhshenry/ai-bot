import { lstatSync } from "node:fs";
import { join, isAbsolute } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { NativeConversationQuery, NativeHistory } from "./native-conversations.ts";
import { mappedSessionTitle, nativeSessionTitleFields } from "./native-session-mapping.ts";

type Row = Record<string,unknown>;
function decode(value:unknown){
  if(typeof value!=="string") return value;
  try { return JSON.parse(value); } catch { return value; }
}
function body(value:unknown) {
  const parts=decode(value);
  if(Array.isArray(parts)) return parts.filter(part=>part?.type==="text" && typeof part.text==="string").map(part=>part.text).join("\n");
  return typeof value==="string" ? value : "";
}
function resets(db:DatabaseSync){
  const ids=new Set<unknown>();
  if (!db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='state_meta'").get()) return ids;
  for(const row of db.prepare("SELECT * FROM state_meta LIMIT 10000").all()) {
    if(!String(row.key).startsWith("gateway.local_policy.v1:")) continue;
    const reset=decode(row.value)?.session_reset;
    for(const id of [reset,reset?.previous_session_id,reset?.old_session_id,reset?.session_id]) if(typeof id==="string") ids.add(id);
  }
  return ids;
}
function describe(row:Row,titleFields?:readonly string[]){
  const cwd=row.cwd ?? row.working_directory ?? decode(row.metadata)?.cwd;
  const model=row.model ?? row.model_name;
  if(typeof cwd!=="string" || !isAbsolute(cwd)) return;
  const time=Number(row.updated_at ?? row.ended_at ?? row.started_at);
  return {id:String(row.id), title:String(mappedSessionTitle(row,titleFields) || row.title || row.id).slice(0,500),cwd,
    model: typeof model === "string" ? model : undefined,ephemeral:false,status:"notLoaded",
    updatedAt:Number.isFinite(time) ? time * (time<1e11 ? 1000 : 1) : undefined};
}

export function readHermesHistory(home:string,query:NativeConversationQuery,signal:AbortSignal):NativeHistory|undefined {
  signal.throwIfAborted();
  const titleFields=nativeSessionTitleFields(query.application);
  if(query.cursor && !/^\d{1,7}$/.test(query.cursor)) return;
  let db:DatabaseSync|undefined;
  try {
    const file=join(home,"state.db");
    if(!lstatSync(file).isFile()) return;
    db=new DatabaseSync(file,{readOnly:true,allowExtension:false});
    db.exec("PRAGMA trusted_schema=OFF; PRAGMA query_only=ON; BEGIN");
    const hidden = resets(db);
    const sessions=db.prepare("SELECT * FROM sessions ORDER BY started_at DESC LIMIT 10001").all();
    if(sessions.length>10000) return;
    const eligible=sessions.filter(row=>typeof row.id==="string" && !hidden.has(row.id) && !row.hidden && !row.archived &&
      !row._delegate_from && !decode(row.metadata)?._delegate_from && !["tool","subagent","delegate"].includes(String(row.source)));
    const rows=new Map(eligible.map(row=>[String(row.id),row]));
    const parent=(row:Row)=>rows.get(String(row.parent_session_id));
    const limit=Math.max(1,Math.min(50,Math.trunc(query.limit || 20))), offset=Number(query.cursor ?? 0);
    const next=(count:number)=>offset+limit<count ? String(offset+limit) : null;
    const ancestors=new Set(eligible.filter(row=>parent(row)?.end_reason==="compression").map(row=>row.parent_session_id));
    if(query.action==="list") {
      const threads=eligible.filter(row=>!ancestors.has(row.id)).map(row=>describe(row,titleFields)).filter(t=>!!t);
      if(!threads.length && eligible.length) return;
      return { threads:threads.slice(offset,offset+limit), nextCursor:next(threads.length) };
    }
    let row=rows.get(query.threadId ?? "");
    if(!row || ancestors.has(row.id)) throw new RangeError("Hermes conversation is unavailable in this profile.");
    const thread=describe(row,titleFields);
    if(!thread) return;
    if(query.action==="inspect") return {thread};
    const index = db.prepare("SELECT 1 FROM sqlite_schema WHERE type='index' AND name='idx_messages_session_active'").get();
    const statement=db.prepare("SELECT id,role,substr(content,1,65536) AS content FROM messages " +
      (index ? "INDEXED BY idx_messages_session_active " : "") +
      "WHERE session_id=? AND role IN ('user','assistant') ORDER BY id DESC LIMIT ? OFFSET ?");
    const turns:NonNullable<NativeHistory["turns"]>=[], visited=new Set<string>();
    let skip=offset;
    while(row && !visited.has(String(row.id))) {
      signal.throwIfAborted();
      const id=String(row.id);
      visited.add(id);
      for(const msg of statement.all(id,limit+1-turns.length,skip)){
        turns.push({id:id+":"+String(msg.id),messages:[{role:String(msg.role),text:body(msg.content).slice(0,16000)}]});
      }
      if(turns.length>limit) break;
      if(skip) skip=Math.max(0,skip-Number(db.prepare("SELECT count(*) AS n FROM messages WHERE session_id=? AND role IN ('user','assistant')").get(id)?.n));
      row=parent(row);
      if(row?.end_reason!=="compression") break;
    }
    return {thread,turns:turns.slice(0,limit),nextCursor:next(offset+turns.length)};
  } catch(error) {
    signal.throwIfAborted();
    if(error instanceof RangeError || query.cursor) throw error;
    return;
  } finally { db?.close(); }
}
