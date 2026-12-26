import { execCli } from "../../procs.ts";

export function hasHermesAcp(version: string) {
  const parts = /(?:^|[^\d])(\d+)\.(\d+)\.\d+/.exec(version);
  return parts !== null && (Number(parts[1]) > 0 || Number(parts[2]) >= 23);
}

type Row=Record<string,any>;
export function hermesTool(tool:Row):Row {
  if(tool.rawInput || !Array.isArray(tool.content)) return tool;
  const content=tool.content;
  if(tool.kind==="execute"){
    const index=content.findIndex(part=>/^\$ [^\r\n]+$/.test(part?.content?.text));
    if(index!==-1) return {...tool,rawInput:{command:content[index].content.text.slice(2)},content:content.filter((_,i)=>i!==index)};
  }
  if(tool.kind==="edit"){
    const diff=content.find(part=>part?.type==="diff" && typeof part.path==="string");
    if(diff) return {...tool,rawInput:{path:diff.path,oldText:diff.oldText,newText:diff.newText}};
  }
  return tool;
}
export function hermesPermission(params:Row){
  return {...params,toolCall:hermesTool(params.toolCall ?? {})};
}
export function hermesDecision(tool:Row,params:Row){
  return /^(?:clarify|model-confirm)-/.test(String(tool.toolCallId ?? params.toolCallId ?? ""));
}
export function removeTemporaryHermesSession(cli:string,env:NodeJS.ProcessEnv,sessionId:unknown) {
  if(typeof sessionId!=="string" || !/^[A-Za-z0-9][A-Za-z0-9._-]{5,159}$/.test(sessionId)) return;
  execCli(cli,["sessions","delete","--yes",sessionId],{env,timeout:15000,maxBuffer:65536},error=>{
    if(error) console.warn("Hermes could not clean a temporary session.");
  });
}
