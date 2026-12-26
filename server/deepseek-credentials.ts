import { readFileSync,statSync } from "node:fs";
import { join } from "node:path";
import { parseEnv } from "node:util";
import { parse } from "yaml";
import { harnessHome } from "./env-path.ts";

export function dshHome(env:NodeJS.ProcessEnv) {
  return env.DSH_HOME || harnessHome("dsh",env);
}

function contents(path:string) {
  try { return statSync(path).size<=1024*1024 ? readFileSync(path,"utf8") : ""; }
  catch { return ""; }
}

const token=(s:unknown)=>typeof s==="string" && /^[\x21-\x7e]{1,8192}$/.test(s.trim()) ? s.trim() : undefined;

export function dshCredential(env:NodeJS.ProcessEnv) {
  const home=dshHome(env);
  let doc;
  try {doc=parse(contents(join(home,".credentials.yaml")));}catch{}
  const account=doc?.records?.["deepseek-account-platform/default"];
  const loggedIn=account?.kind==="grant" && account.payload?.version===1 && !!token(account.payload.token);
  let key=token(doc?.refs?.DEEPSEEK_API_KEY) ?? token(doc?.DEEPSEEK_API_KEY) ?? token(env.DEEPSEEK_API_KEY);
  if(!key){
    try {key=token(parseEnv(contents(join(home,".env"))).DEEPSEEK_API_KEY);}catch{}
  }
  return {key,loggedIn};
}
