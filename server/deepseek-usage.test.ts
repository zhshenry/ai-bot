import {afterEach,expect,test,vi} from "vitest";
import {mkdtempSync,writeFileSync,rmSync,mkdirSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {createServer} from "node:http";
import {once} from "node:events";
import {createDeepSeekUsage} from "./deepseek-usage.ts";
import {nativeCliConfig} from "./native-cli-config.ts";

const roots:string[]=[];
function directory(){
  const home=mkdtempSync(join(tmpdir(),"dsh-usage-"));roots.push(home);return home;
}
afterEach(()=>{for(const root of roots.splice(0))rmSync(root,{recursive:true,force:true});});

const balance={is_available:true,balance_infos:["USD","CNY","USD"].map(currency=>({currency,total_balance:"13.00",topped_up_balance:"12.00",granted_balance:"1.00"}))};
const fakeKey="fixture-value";

test("A DSH request uses only the configured public balance route and a bounded key, in documented precedence",async()=>{
  const home=directory(),env={DSH_HOME:home,DEEPSEEK_API_KEY:"environment"};
  const yaml=join(home,".credentials.yaml");
  writeFileSync(yaml,"version: 1\nrefs:\n  DEEPSEEK_API_KEY: "+fakeKey+"\n");
  writeFileSync(join(home,".env"),"export DEEPSEEK_API_KEY='dotenv' # unused\n");
  const seen:string[]=[];
  const server=createServer((req,res)=>{
    seen.push(req.headers.authorization ?? "");
    res.setHeader("Content-Type","application/json");
    res.end(JSON.stringify(balance));
  }).listen(0,"127.0.0.1");
  try{
    await once(server,"listening");
    const port=(server.address() as {port:number}).port;
    const usage=createDeepSeekUsage(async(url,init)=>{
      expect(String(url)).toBe("https://api.deepseek.com/user/balance");
      expect(init).toMatchObject({method:"GET",redirect:"error",credentials:"omit"});
      return fetch("http://127.0.0.1:"+port,init);
    });
    const [first,other]=await Promise.all([usage(env),usage(env)]);
    expect(other).toEqual(first);
    expect(first.status).toBe("available");
    expect(first.balances.map(row=>row.currency)).toEqual(["CNY","USD"]);
    expect(first.balances[0]).toEqual({currency:"CNY",total:"13.00",toppedUp:"12.00",granted:"1.00"});
    expect(JSON.stringify(first)).not.toContain(fakeKey);
    writeFileSync(yaml,"DEEPSEEK_API_KEY: flat\n");
    await usage(env);
    rmSync(yaml);
    await usage(env);
    await usage({DSH_HOME:home});
    expect(seen).toEqual(["Bearer "+fakeKey,"Bearer flat","Bearer environment","Bearer dotenv"]);
  }finally{server.closeAllConnections();server.close();}
});

test("DSH rejects redirects, malformed and oversized replies and never sends a login grant",async()=>{
  const home=directory(),api={DSH_HOME:home,DEEPSEEK_API_KEY:fakeKey};
  const send=vi.fn(async()=>Response.json(balance));
  const usage=createDeepSeekUsage(send);
  expect((await usage({DSH_HOME:home})).status).toBe("unavailable");
  writeFileSync(join(home,".credentials.yaml"),"version: 1\nrecords:\n  deepseek-account-platform/default:\n    kind: grant\n    payload:\n      version: 1\n      token: secret-not-for-balance\n      issuer: https://example.invalid");
  expect((await usage({DSH_HOME:home})).status).toBe("account-login");
  expect(send).not.toHaveBeenCalled();
  for(const bad of [Response.json({...balance,is_available:1}),Response.json({...balance,balance_infos:[{...balance.balance_infos[0],total_balance:"NaN"}]}),
    Response.json({...balance,balance_infos:[{...balance.balance_infos[0],currency:"XYZ"}]}),new Response("a".repeat(32769)),Response.redirect("https://example.invalid")]){
    expect((await createDeepSeekUsage(async()=>bad)(api)).status).toBe("unavailable");
  }
});

test("DSH deduplicates unauthorized keys and enforces Retry-After even during manual refresh",async()=>{
  const env={DSH_HOME:directory(),DEEPSEEK_API_KEY:fakeKey};
  let now=1000000000000;
  const send=vi.fn(async()=>Response.json(balance))
    .mockResolvedValueOnce(new Response(null,{status:401}))
    .mockResolvedValueOnce(new Response(null,{status:429,headers:{"retry-after":"120"}}));
  const usage=createDeepSeekUsage(send,()=>now);
  expect((await usage(env)).status).toBe("expired");
  expect((await usage(env,true)).status).toBe("expired");
  expect(send).toHaveBeenCalledTimes(1);
  env.DEEPSEEK_API_KEY="changed";
  expect((await usage(env)).status).toBe("unavailable");
  now+=119999;
  await usage(env,true);
  expect(send).toHaveBeenCalledTimes(2);
  now+=2;
  expect((await usage(env)).status).toBe("available");
});

test("DSH native configuration resolves ACP, global and Desktop routes in priority order",()=>{
  const root=directory(),env={DSH_HOME:root};
  const info=()=>nativeCliConfig("deepseekAgent",env);
  const write=(dir:string,id:string,name:string)=>{
    mkdirSync(join(root,dir),{recursive:true});
    writeFileSync(join(root,dir,"cordis.patch.yml"),"- id: "+id+"\n  config:\n    provider: profile\n    model: "+name+"\n");
  };
  write("profiles/desktop","agent-default-model","desktop");
  expect(info().defaultModel).toBe("profile/desktop");
  const before=info().modelScope;
  write("","agent-default-model","main");
  expect(info().defaultModel).toBe("profile/main");
  expect(info().modelScope).not.toBe(before);
  write("profiles/acp","acp","selected");
  expect(info().defaultModel).toBe("profile/selected");
});
