import { afterEach, expect, test } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { nativeCliConfig } from "../../native-cli-config.ts";
import { readNativeFiles } from "../../native-conversation-files.ts";
import { findCliCandidates } from "../../env-path.ts";
import { traeSupport } from "./trae-cn.ts";
import { qoderSupport, parseQoderModels } from "./qoder-cn.ts";
import { codebuddySupport } from "./codebuddy.ts";
import { codebuddyUpdate } from "./codebuddy-dialect.ts";
import { hasHermesAcp } from "./hermes-dialect.ts";
import { hermesDirectory, nativeCredentials } from "../../native-cli-account.ts";
import type { SendTurnInput } from "../../contracts.ts";

test("Hermes ACP needs a supported protocol version", () => {
  expect(hasHermesAcp("hermes 0.22.4")).toBe(false);
  expect(hasHermesAcp("v0.23.0")).toBe(true);
  expect(hasHermesAcp("Hermes 1.0.8")).toBe(true);
  expect(hasHermesAcp("unknown")).toBe(false);
});

const roots: string[] = [];
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "native-products-"));
  roots.push(dir);
  return dir;
}
afterEach(() => { for (const dir of roots.splice(0)) rmSync(dir, {recursive:true,force:true}); });

test("TRAE keeps global options ahead of acp serve and never turns off the sandbox", () => {
  const home = fixture();
  const env: NodeJS.ProcessEnv = { HOME: home, USERPROFILE: home };
  const dir = join(home, ".trae");
  mkdirSync(join(dir, "cli"), { recursive:true });
  writeFileSync(join(dir,"traecli.toml"), 'model="demo"\nmodel_reasoning_effort="high"');
  expect(nativeCliConfig("traeAgent", env).defaultModel).toEqual("demo");
  expect(traeSupport.isAuthenticated(env, {cli:"traecli",fullAuto:false}, "")).toBe(false);
  writeFileSync(join(dir,"cli","auth.json"),'{"token":"fixture"}');
  expect(traeSupport.isAuthenticated(env, {cli:"traecli",fullAuto:false}, "")).toBe(true);
  for (const approvalMode of ["ask","auto","full"]) {
    const config = { cli:"traecli", fullAuto:approvalMode === "full" };
    traeSupport.transformEnv?.(env, config, "", {});
    const argv = traeSupport.spawnArgs(config, {approvalMode,model:"demo",effort:"high"} as SendTurnInput);
    expect(argv.slice(-2)).toEqual(["acp","serve"]);
    expect(argv).not.toContain("--yolo");
    expect(argv[argv.indexOf("--permission-mode")+1]).toBe(approvalMode === "ask" ? "default":"auto");
    expect(env.RUST_LOG).toBe("error");
  }
  for(const driver of [traeSupport,codebuddySupport,qoderSupport]) expect(driver.elicitationForm).toBe(true);
});

test("Qoder CN prefers local CN executable with legacy fallback, scopes profiles and avoids fake models", () => {
  const home = fixture();
  const exe = (name:string) => join(home,name + (process.platform === "win32" ? ".exe" : ""));
  writeFileSync(exe("qodercn"), "");
  expect(findCliCandidates("qoderclicn",home)[0].toLowerCase()).toBe(exe("qodercn").toLowerCase());
  writeFileSync(exe("qoderclicn"), "");
  expect(findCliCandidates("qodercn",home)[0].toLowerCase()).toBe(exe("qoderclicn").toLowerCase());
  expect(nativeCliConfig("qoderCnAgent", {QODERCN_CLI_HOME:home}).directory).toBe(join(home,".qoder-cn"));
  expect(nativeCliConfig("qoderCnAgent", {QODERCN_CLI_HOME:home,QODERCN_CONFIG_DIR:home}).directory).toBe(home);
  expect(parseQoderModels("Models:\n\u001b[32mName (model-x)\u001b[0m\nauto\nwarning: foo\npref...").options.map(o=>o.id)).toEqual(["model-x","auto"]);
  expect(qoderSupport.isAuthenticated({ QODERCN_CONFIG_DIR:home },{cli:"qoderclicn",fullAuto:false},"")).toBe(false);
});

test("CodeBuddy never creates a model-probe session, corrects shell exit, and never automatically accepts a plan", () => {
  const env:NodeJS.ProcessEnv={HOME:fixture()};
  const config={cli:"codebuddy",fullAuto:false};
  codebuddySupport.transformEnv?.(env,config,"",{});
  expect(env.CODEBUDDY_CONFIG_DIR).toBeUndefined();
  expect(codebuddySupport.models.options).toHaveLength(5);
  expect(codebuddySupport.isDecisionRequest?.({_meta:{"codebuddy.ai/plan":"Plan A"}},{})).toBe(true);
  expect(codebuddyUpdate({sessionUpdate:"tool_call_update",status:"completed",_meta:{"codebuddy.ai/rawResponse":{exitCode:2},"codebuddy.ai/toolName":"Bash"}})).toMatchObject({status:"failed",title:"Bash"});
});

test("CodeBuddy falls back on old versions even if a named native elevated mode is offered",async()=>{
  const requested:string[]=[];
  for(const agentVersion of ["2.120.0","2.121.0"]){
    const request=async (_method:string,params:unknown)=>{requested.push((params as {modeId:string}).modeId);};
    await codebuddySupport.configureSession!({request,agentVersion,sessionId:"one",config:{cli:"codebuddy",fullAuto:false},turn:{threadId:"test",text:"",approvalMode:"full"},
      sessionModels:[],sessionModes:{currentModeId:"ask",availableModes:[{id:"default"},{id:"fullAccess"}]},configOptions:[],instanceId:"test",env:{},notice:()=>{}});
  }
  expect(requested).toEqual(["default","fullAccess"]);
});

test("Qoder and CodeBuddy local history honor workspace, title and injected transcript rows", () => {
  const home=fixture(), root=join(home,"projects","workspace");
  mkdirSync(root,{recursive:true});
  const rows=[{type:"workspace-directories",directories:[home]},{type:"runtime-config",model:"local-model"},
    {type:"user",message:{content:"injected"},providerData:{skipRun:true}},
    {type:"user",message:{content:[{type:"input_text",text:"sample"}]}},{type:"summary",summary:"My session"}];
  writeFileSync(join(root,"abc.jsonl"),rows.map(row=>JSON.stringify(row)).join("\n"));
  for(const kind of ["qoderCnAgent","workbuddyCodeAgent"] as const) {
    const h=readNativeFiles(kind,home,{application:"fixture",action:"read",threadId:"abc"},new AbortController().signal);
    expect(h.thread).toMatchObject({title:"My session",cwd:home,model:"local-model"});
    expect(h.turns).toHaveLength(1);
    expect(h.turns?.[0].messages[0].text).toBe("sample");
  }
});

test("Hermes profile roots reject traversal and tombstones and empty credentials never claim authentication", () => {
  const home=fixture(), root=join(home,".hermes"), profile=join(root,"profiles","custom");
  mkdirSync(profile,{recursive:true});
  writeFileSync(join(root,"active_profile"),"custom");
  const env={HOME:home,USERPROFILE:home};
  expect(hermesDirectory(env)).toBe(profile);
  expect(nativeCredentials("hermesAgent",env)).toBe(false);
  writeFileSync(join(profile,".env"),"OPENAI_API_KEY=fixture");
  expect(nativeCredentials("hermesAgent",env)).toBe(true);
  writeFileSync(join(profile,".deleted"),"");
  expect(hermesDirectory(env)).toBe(root);
  writeFileSync(join(root,"active_profile"),"../custom");
  expect(hermesDirectory(env)).toBe(root);
});
