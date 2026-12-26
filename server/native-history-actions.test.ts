import { expect, test } from "vitest";
import { mkdirSync,mkdtempSync,readFileSync,writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { createNativeCliApps } from "./native-cli-apps.ts";
import { CodeBuddyDriver } from "./drivers/acp/codebuddy.ts";
import { PiDriver } from "./drivers/pi.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import type { InstanceConfigMap } from "./contracts.ts";

function fixture(id:"workbuddy-code"|"pi") {
  const home=mkdtempSync(join(tmpdir(),"history-action-"));
  const file=join(home,"source.json");
  const cli=fileURLToPath(new URL("./testing/fake-native-conversations.ts",import.meta.url));
  const set=(offerFork:boolean,compact:boolean)=>writeFileSync(file,JSON.stringify({id:"source",offerFork,compact,model:"fixture/model",defaultModel:"fixture/model",cwd:home,turns:[]}));
  set(true,true);
  const environment={HOME:home,USERPROFILE:home,PI_CODING_AGENT_DIR:home,FAKE_NATIVE_KIND:id,FAKE_NATIVE_STORE:file,FAKE_NATIVE_LOG:join(home,"requests.jsonl")};
  const driver=id==="pi"?PiDriver:CodeBuddyDriver;
  const configs:InstanceConfigMap={[id]:{driver:id==="pi"?"piAgent":"workbuddyCodeAgent",cliConnected:true,config:{cli},environment}};
  const apps=createNativeCliApps(()=>configs,()=>driver);
  const edit=(thread:string,action:"fork"|"compact"|"rename",title?:string)=>apps.historyAction!(id,thread,action,{botId:"fixture",threadId:"chat",text:"",cwd:home},AbortSignal.timeout(15000),title);
  const close=async()=>{await apps.dispose?.();await removeTempDir(home);};
  return {home,edit,set,close,file};
}

test("ACP profile edits require actual fork and slash capabilities and do not send chat messages",async()=>{
  const {set,edit,close,file}=fixture("workbuddy-code");
  try {
    set(false,false);
    await expect(edit("source","fork")).rejects.toThrow(/fork/i);
    await expect(edit("source","compact")).rejects.toThrow(/compact/i);
    set(true,true);
    expect(await edit("source","fork")).toEqual({status:"forked",threadId:"fork-source"});
    expect(await edit("source","compact")).toEqual({status:"compacted",threadId:"source"});
    expect(JSON.parse(readFileSync(file,"utf8")).turns).toEqual([]);
  } finally { await close(); }
},60000);

test("Pi history actions verify the original file, read back rename and leave the source intact on fork",async()=>{
  const {home,edit,close}=fixture("pi");
  try {
    const dir=join(home,"sessions","project");
    mkdirSync(dir,{recursive:true});
    const path=join(dir,"main.jsonl");
    writeFileSync(path,[{type:"session",id:"main-session",cwd:home},{type:"model_change",id:"m1",parentId:null,provider:"fixture",modelId:"model"}].map(x=>JSON.stringify(x)).join("\n")+"\n");
    expect(await edit(path,"rename","Updated title")).toEqual({status:"renamed",threadId:path});
    const bytes=readFileSync(path);
    expect(bytes.toString()).toContain("Updated title");
    expect(await edit(path,"fork")).toEqual({status:"forked",threadId:join(dir,"copy.jsonl")});
    expect(readFileSync(path)).toEqual(bytes);
    expect(await edit(path,"compact")).toEqual({status:"compacted",threadId:path});
    await expect(edit(join(home,"source.json"),"compact")).rejects.toThrow();
  } finally { await close(); }
},60000);
