import { expect, test, vi } from "vitest";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { createNativeCliApps, nativeWarmOptions } from "./native-cli-apps.ts";
import { PiDriver } from "./drivers/pi.ts";
import { TraeCnDriver } from "./drivers/acp/trae-cn.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import type { InstanceConfigMap, SendTurnInput } from "./contracts.ts";

test("real TRAE provider reuses identical delegations, isolates bots, invalidates config and releases on shutdown", async () => {
  const home=mkdtempSync(join(tmpdir(),"cli-warm-acp-"));
  const file=join(home,"fake-native.json");
  const cli=fileURLToPath(new URL("./testing/fake-native-conversations.ts",import.meta.url));
  writeFileSync(file,JSON.stringify({id:"session",model:"fixture-model",defaultModel:"fixture-model",createFixture:true,cwd:home,turns:[]}));
  const environment={HOME:home,USERPROFILE:home,TRAECLI_HOME:home,FAKE_NATIVE_KIND:"trae-cn",FAKE_NATIVE_STORE:file,FAKE_NATIVE_LOG:join(home,"requests.jsonl")};
  const configs:InstanceConfigMap={"trae-cn":{driver:"traeAgent",cliConnected:true,config:{cli},environment}};
  const closed:number[]=[];
  let created=0;
  const driver:typeof TraeCnDriver={...TraeCnDriver,create:async input=>{
    const seq=++created;
    const instance=await TraeCnDriver.create(input);
    const dispose=instance.dispose.bind(instance);
    instance.dispose=async()=>{await dispose();closed.push(seq);};
    return instance;
  }};
  const apps=createNativeCliApps(()=>configs,kind=>kind==="traeAgent"?driver:undefined,undefined,nativeWarmOptions);
  const run=async(botId:string)=>{
    const parent:SendTurnInput={botId,threadId:crypto.randomUUID(),text:"Delegate",cwd:home,approvalMode:"ask"};
    const answer=await apps.run("trae-cn","Reply with the fixture greeting",parent,AbortSignal.timeout(30000),vi.fn());
    expect(answer.ok,answer.text).toBe(true);
    expect(answer.text).toContain("blue orchid");
  };
  try {
    await run("alice"); await run("alice");
    expect(created).toBe(1);
    const calls=readFileSync(environment.FAKE_NATIVE_LOG,"utf8").trim().split("\n").map(line=>JSON.parse(line));
    expect(calls.filter(c=>c.method==="session/new")).toHaveLength(2);
    expect(calls.filter(c=>c.method==="session/close")).toHaveLength(1);
    expect(new Set(calls.filter(c=>c.method==="session/prompt").map(c=>c.pid)).size).toBe(1);
    await run("bob");
    expect(created).toBe(2);
    configs["trae-cn"].environment={...environment,TRAECLI_PROFILE:"test-profile"};
    await run("bob");
    expect(created).toBe(3);
    expect(JSON.parse(readFileSync(file,"utf8")).turns).toHaveLength(4);
    await vi.waitFor(()=>expect(closed).toHaveLength(2));
  } finally { await apps.dispose?.(); await removeTempDir(home); }
  expect(closed.sort()).toEqual([1,2,3]);
}, 120000);

test("native Pi transient delegation reuses a process only with an identical profile and always creates a fresh session",async()=>{
  const home=mkdtempSync(join(tmpdir(),"cli-warm-pi-"));
  const file=join(home,"fake-native.json");
  const cli=fileURLToPath(new URL("./testing/fake-native-conversations.ts",import.meta.url));
  writeFileSync(file,JSON.stringify({id:"source",model:"fixture/model",defaultModel:"fixture/model",cwd:home,turns:[]}));
  const environment={HOME:home,USERPROFILE:home,PI_CODING_AGENT_DIR:home,FAKE_NATIVE_KIND:"pi",FAKE_NATIVE_STORE:file,FAKE_NATIVE_LOG:join(home,"requests.jsonl")};
  const configs:InstanceConfigMap={pi:{driver:"piAgent",cliConnected:true,config:{cli},environment}};
  const apps=createNativeCliApps(()=>configs,kind=>kind==="piAgent"?PiDriver:undefined,undefined,nativeWarmOptions);
  const run=async(botId:string,approvalMode:"ask"|"auto")=>{
    const parent:SendTurnInput={botId,threadId:crypto.randomUUID(),text:"Delegate",cwd:home,approvalMode};
    const answer=await apps.run("pi","Reply with the greeting",parent,AbortSignal.timeout(10000),vi.fn());
    expect(answer.ok,answer.text).toBe(true);
  };
  try{
    await run("alice","ask"); await run("alice","ask"); await run("alice","auto"); await run("bob","auto");
    const calls=readFileSync(environment.FAKE_NATIVE_LOG,"utf8").trim().split("\n").map(line=>JSON.parse(line));
    const pids=calls.filter(c=>c.method==="new_session").map(c=>c.pid);
    expect(pids).toHaveLength(4);
    expect(pids[0]).toBe(pids[1]);
    expect(new Set(pids).size).toBe(3);
    for(const call of calls.filter(c=>c.method==="prompt")) expect(call.message).toBe("Reply with the greeting");
    for(const call of calls.filter(c=>c.argv)) expect(call.argv).toEqual(expect.arrayContaining(["--append-system-prompt","--no-session"]));
  }finally {await apps.dispose?.();await removeTempDir(home);}
},60000);
