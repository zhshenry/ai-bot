import type { ModelCatalog } from "../../contracts.ts";

type Row = Record<string,any>;

export function codebuddyCatalog(base:ModelCatalog,session:Row|undefined):ModelCatalog {
  const models=session?.models?.availableModels;
  if(!Array.isArray(models)) return base;
  const options=[...base.options];
  for(const row of models.slice(0,500)){
    const id=row?.modelId;
    if(typeof id!=="string" || !id.trim() || id.length>256) continue;
    const efforts=row?._meta?.effortOptions ?? session?._meta?.effortOptions;
    const variants=Array.isArray(efforts) ? efforts.flatMap(raw=>{
      const value=typeof raw==="string" ? raw : raw?.value ?? raw?.id;
      return typeof value==="string" && value.length<=40 ? [{id:value,label:String(raw?.name ?? raw?.label ?? value).slice(0,120)}] : [];
    }):[];
    const item={id,label:String(row.name||id).slice(0,256),...(variants.length?{variants}:{})};
    const index=options.findIndex(o=>o.id===id);
    if(index===-1) options.push(item);else options[index]=item;
  }
  return {default:base.default,options};
}

export function codebuddyUpdate(update:Row):Row|null {
  if (update.sessionUpdate !== "tool_call" && update.sessionUpdate !== "tool_call_update") return update;
  const meta = update._meta ?? {}, response = meta["codebuddy.ai/rawResponse"];
  const title = meta["codebuddy.ai/toolName"] || update.title;
  const failed = title === "Bash" && typeof response?.exitCode === "number" && response.exitCode !== 0;
  if (update.sessionUpdate === "tool_call_update" && !failed && !update.status && update.rawOutput == null && !update.content?.length && typeof update.rawInput === "string") return null;
  const result = {...update};
  if (title) result.title = title;
  if (failed) result.status = "failed";
  if (meta.type === "skill" && typeof meta.description === "string") result.title = meta.description;
  if (Array.isArray(update.content)) {
    const seen = new Set<string>();
    result.content = update.content.filter((part:Row) => {
      const text = part?.content?.text;
      if (!text) return true;
      if (seen.has(text)) return false;
      seen.add(text);
      return true;
    });
  }
  return result;
}

export function codebuddyPermission(params:Row):Row {
  const tool = params.toolCall ?? {}, meta = tool._meta ?? params._meta;
  const plan = meta?.["codebuddy.ai/plan"];
  if (!plan) return params;
  return {...params,toolCall:{...tool, title:"ExitPlanMode", rawInput:{...tool.rawInput,plan,planFilePath:meta.planFilePath}}};
}
