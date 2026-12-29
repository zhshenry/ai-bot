import { createHash } from "node:crypto";
import { readdirSync } from "node:fs";
import { isAbsolute,join } from "node:path";
import { readDshLog } from "./dsh-session-transcript.ts";
import type { NativeConversationQuery } from "./native-conversations.ts";

const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const limit = (query: NativeConversationQuery) => Math.max(1, Math.min(50, Math.trunc(query.limit || 20)));
async function main(input:{root:string;query:NativeConversationQuery;titleFields?:readonly string[]}){
    const paths=new Map<string,string>(), budget={bytes:0};
    const directories=(path:string)=>readdirSync(path,{withFileTypes:true}).filter(entry=>entry.isDirectory());
    try {
      for(const project of directories(input.root)){
        const parent=join(input.root,project.name);
        for(const session of directories(parent)){
          if(paths.size>=10000 || paths.has(session.name)) throw new Error("DSH history is ambiguous or too large.");
          if(input.query.action==="list" || session.name===input.query.threadId) paths.set(session.name,join(parent,session.name));
        }
      }
    }catch(error){
      if((error as NodeJS.ErrnoException).code!=="ENOENT" || input.query.action!=="list") throw error;
    }
    const root=input.root;
    const query = input.query, count = limit(query), scope = hash([root, query.action, query.threadId ?? ""]);
    let cursor: { scope: string; revision: string; offset: number } | undefined;
    if (query.cursor) {
      try { cursor = JSON.parse(Buffer.from(query.cursor, "base64url").toString()); } catch { throw new Error("Invalid DSH history cursor."); }
      if (cursor?.scope !== scope || typeof cursor.revision !== "string" || !Number.isSafeInteger(cursor.offset) || cursor.offset < 0) throw new Error("Invalid DSH history cursor.");
    }
    const next = (revision: string, offset: number) => Buffer.from(JSON.stringify({ scope, revision, offset })).toString("base64url");
    if (query.action === "list") {
      const listed=[];
      for(const [id,dir] of paths){
        const log=await readDshLog(dir,id,budget,input.titleFields);
        if(log) listed.push({thread:log.thread,revision:log.revision});
      }
      listed.sort((a,b)=>b.thread.updatedAt-a.thread.updatedAt || a.thread.id.localeCompare(b.thread.id));
      const revision=hash(listed.map(row=>[row.thread.id,row.revision]));
      if(cursor && cursor.revision!==revision) throw new Error("DSH history changed between pages.");
      const offset=cursor?.offset ?? 0,threads=listed.slice(offset,offset+count).map(row=>row.thread);
      return {capabilities:{read:true,resume:true},threads,nextCursor:offset+threads.length<listed.length ? next(revision,offset+threads.length) : null,
        source: "saved-native-log", liveStatus: "unknown" };
    }
    if (!query.threadId) throw new Error("Choose an exact DSH session ID.");
    const dir=paths.get(query.threadId);
    const log=dir && await readDshLog(dir,query.threadId,budget,input.titleFields);
    if(!log) throw new Error("No matching project session.");
    const {thread,revision,turns}=log;
    if (query.action === "inspect") return { thread, source: "saved-native-log", liveStatus: "unknown" };
    if (query.action !== "read") throw new Error("DSH local history is read-only.");
    if (cursor && cursor.revision !== revision) throw new Error("DSH history changed between pages. Refresh this transcript.");
    const offset = cursor?.offset ?? 0, page = []; let size = 0;
    for (const turn of turns.slice(offset, offset + count)) {
      const length = turn.messages[0]!.text.length;
      if (size + length > 8_000) break;
      size += length; page.push(turn);
    }
    return { thread, turns: page, nextCursor: offset + page.length < turns.length ? next(revision, offset + page.length) : null,
      source: "saved-native-log", liveStatus: "unknown", truncated: false };

}

let input = "";
for await (const chunk of process.stdin) {
  input += chunk;
  if (input.length > 16_384) { process.exitCode = 1; break; }
}
try {
  if (process.exitCode) throw new Error("DSH query input exceeds its budget.");
  const value = JSON.parse(input);
  if (!isAbsolute(value.entry) || !isAbsolute(value.root) || !["zstd", "none"].includes(value.compression)) throw new Error("Invalid DSH history source.");
  console.log(JSON.stringify({ ok: true, result: await main(value) }));
} catch (error) {
  console.log(JSON.stringify({ ok: false, code: (error as { code?: string }).code === "unsupported-version" ? "unsupported-version" : "read-refused",
    text: "DSH local history is unsupported, changed, corrupt or outside its read budget. No session was changed; refresh the source or verify its native persistence version and configuration." }));
  process.exitCode = 1;
}
