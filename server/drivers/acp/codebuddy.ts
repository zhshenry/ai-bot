import { nativeCredentials } from "../../native-cli-account.ts";
import { codebuddyPermission, codebuddyUpdate } from "./codebuddy-dialect.ts";
import { createAcpDriver, type AcpSupport } from "./core.ts";

function atLeast(version:unknown,minimum:number) {
  const found=/^v?(\d+)\.(\d+)\.\d+(?:\+[\w.-]+)?$/.exec(String(version));
  return !!found && (Number(found[1])>2 || Number(found[1])===2 && Number(found[2])>=minimum);
}

const aliases = ["default-model", "fast-model", "balanced-model", "primary-model", "deep-model"];
export const codebuddySupport: AcpSupport = {
  driverKind: "workbuddyCodeAgent", displayName: "WorkBuddy Code", defaultCli: "codebuddy", nativeSource: "codebuddy.acp",
  models: { default: "default-model", options: aliases.map(id=>({id,label:id})) },
  effortLevels: ["low", "medium", "high"],
  selectModel: { configId: "model", agentDefault: "default-model", allowLegacy: true },
  install: {
    manualOnly: true,
    command: {win32:"irm https://www.codebuddy.cn/cli/install.ps1 | iex", linux:"npm install -g @tencent-ai/codebuddy-code"},
    docsUrl:"https://www.codebuddy.cn/cli", signInCommand:"codebuddy",
  },
  credentialEnv:["CODEBUDDY_API_KEY","CODEBUDDY_AUTH_TOKEN"],
  spawnArgs: () => ["--acp"],
  steer:{kind:"request",method:"session/steer",supported(init){
    const version=String((init as {agentInfo?:{version?:string}})?.agentInfo?.version ?? "");
    return atLeast(version,134);
  }},
  elicitationForm: true, restartOnMcpChange: true,
  updateFilter: () => codebuddyUpdate,
  permissionRequest: codebuddyPermission,
  isDecisionRequest: (tool,params)=> !!(tool._meta?.["codebuddy.ai/plan"] || params._meta?.["codebuddy.ai/plan"]) ||
    /AskUserQuestion|ExitPlanMode/i.test(tool.title ?? tool._meta?.["codebuddy.ai/toolName"] ?? ""),
  allowsAlone: (_id,turn) => (turn.approvalModeNow?.() ?? turn.approvalMode) === "full",
  async configureSession({request,sessionId,config,turn,sessionModes,expectMode,configOptions,agentVersion}) {
    if (sessionModes) {
      const level=turn.approvalMode ?? (config.fullAuto ? "full" : "ask");
      const wanted = level === "auto" ? "auto" : level === "edits" ? "acceptEdits" : level === "full" ? "fullAccess" : "default";
      const modes=sessionModes.availableModes.map(m=>m.id);
      const modeId=atLeast(agentVersion,121) && !turn.guestConfined && modes.includes(wanted) ? wanted : "default";
      if (!modes.includes(modeId)) throw new Error("CodeBuddy did not advertise a compatible approval mode.");
      expectMode?.(modeId);
      if (modeId !== sessionModes.currentModeId) await request("session/set_mode",{sessionId,modeId});
    }
    if (turn.effort && configOptions.some(o=>o.id === "thought_level" && o.currentValue !== turn.effort)) {
      await request("session/set_config_option",{sessionId,configId:"thought_level",value:turn.effort});
    }
  },
  loginNote: "Run codebuddy and sign in with your CodeBuddy or enterprise account.",
  skipsAuthenticate: () => true, pickAuthMethod: () => null, authFailure: "fail",
  isAuthenticated: env => nativeCredentials("workbuddyCodeAgent", env),
};

export const CodeBuddyDriver = createAcpDriver(codebuddySupport);
