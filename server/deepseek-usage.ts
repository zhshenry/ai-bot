import { createHash } from "node:crypto";
import type { LocalAiBalanceEntry,LocalAiBalanceSummary } from "../shared/local-ai-apps.ts";
import { dshCredential } from "./deepseek-credentials.ts";
import { remoteFetch,remoteRoute } from "./github/mcp-network.ts";

const endpoint="https://api.deepseek.com/user/balance";
const limit=32*1024;

function amount(raw:unknown) {
  if(typeof raw!=="string" || !/^-?\d{1,18}(?:\.\d{1,12})?$/.test(raw)) throw new Error("Invalid amount");
  return raw;
}

async function parseBalances(response:Response) {
  if(!response.body || Number(response.headers.get("content-length"))>limit) {
    await response.body?.cancel(); throw new Error("Invalid response size");
  }
  const chunks:Buffer[]=[];
  let size=0;
  for await(const chunk of response.body){
    if((size+=chunk.byteLength)>limit) throw new Error("Oversized response");
    chunks.push(Buffer.from(chunk));
  }
  const body=JSON.parse(Buffer.concat(chunks).toString("utf8"));
  if(typeof body?.is_available!=="boolean" || !Array.isArray(body.balance_infos) || !body.balance_infos.length) throw new Error("Missing balance");
  const entries=new Map<string,LocalAiBalanceEntry>();
  for(const {currency,total_balance,topped_up_balance,granted_balance} of body.balance_infos){
    if(currency!=="CNY" && currency!=="USD") throw new Error("Unsupported currency");
    const entry={currency,total:amount(total_balance),toppedUp:amount(topped_up_balance),granted:amount(granted_balance)};
    if(entries.has(currency) && JSON.stringify(entry)!==JSON.stringify(entries.get(currency))) throw new Error("Ambiguous balance");
    entries.set(currency,entry);
  }
  return Array.from(entries.values()).sort((a,b)=>a.currency.localeCompare(b.currency));
}

function cooldown(header:string|null,now:number) {
  const ms=header && /^\d+$/.test(header) ? Number(header)*1000 : Date.parse(header ?? "")-now;
  return Number.isFinite(ms) && ms>0 ? Math.min(ms,24*3600000) : 60000;
}
const empty=(status:LocalAiBalanceSummary["status"]):LocalAiBalanceSummary=>({kind:"balance",status,balances:[]});

export function createDeepSeekUsage(send?:typeof fetch,now=Date.now) {
  const pending=new Map<string,Promise<LocalAiBalanceSummary>>();
  const cache=new Map<string,{until:number;locked:boolean;summary:LocalAiBalanceSummary}>();
  return async function usage(env:NodeJS.ProcessEnv,refresh=false):Promise<LocalAiBalanceSummary>{
    const {key,loggedIn}=dshCredential(env);
    if(!key) return empty(loggedIn?"account-login":"unavailable");
    const id=createHash("sha256").update(key).digest("hex");
    const active=pending.get(id);
    if(active) return active;
    const saved=cache.get(id);
    if(saved && saved.until>now() && (saved.locked || !refresh)) return saved.summary;
    const remember=(summary:LocalAiBalanceSummary,lifetime:number,locked=false)=>{
      if(cache.size>=32) cache.delete(cache.keys().next().value!);
      cache.set(id,{summary,until:now()+lifetime,locked});
      return summary;
    };
    const work = async()=>{
      try {
        const route=remoteRoute(endpoint);
        const request=send ?? (route?remoteFetch(endpoint,route):fetch);
        const response=await request(endpoint,{method:"GET",credentials:"omit",redirect:"error",signal:AbortSignal.timeout(15000),
          headers:{accept:"application/json",authorization:"Bearer "+key}});
        if(response.status!==200 || response.redirected){
          await response.body?.cancel();
          if(response.status===401 || response.status===403) return remember(empty("expired"),300000,true);
          if(response.status===429) return remember(empty("unavailable"),cooldown(response.headers.get("retry-after"),now()),true);
          return empty("unavailable");
        }
        const balances=await parseBalances(response);
        return remember({kind:"balance",status:"available",balances,updatedAt:new Date(now()).toISOString()},60000);
      } catch {return empty("unavailable");}
    };
    const result=work().finally(()=>pending.delete(id));
    pending.set(id,result);
    return result;
  };
}

export const loadDeepSeekUsage=createDeepSeekUsage();
