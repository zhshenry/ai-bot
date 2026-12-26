import { nativeCredentials } from "../../native-cli-account.ts";
import { createAcpDriver, type AcpSupport } from "./core.ts";

export const traeSupport: AcpSupport = {
  driverKind: "traeAgent", displayName: "TRAE CN", defaultCli: "traecli", nativeSource: "traecli.acp",
  models: { default: "agent-default", options: [{ id: "agent-default", label: "Agent default" }] },
  effortLevels: ["low", "medium", "high"],
  install: {
    command: { win32: "irm https://trae.cn/trae-cli/install.ps1 | iex", linux: "sh -c \"$(curl -fsSL https://trae.cn/trae-cli/install.sh)\"" },
    docsUrl: "https://docs.trae.cn/", signInCommand: "traecli",
  },
  credentialEnv:["TRAECLI_PAT", "TRAECLI_TOKEN"],
  transformEnv(env) { env.RUST_LOG ??= "error"; },
  spawnArgs(config, turn) {
    const mode = turn.approvalMode ?? (config.fullAuto ? "full" : "ask");
    const args = ["--permission-mode", mode === "full" || mode === "auto" ? "auto" : "default"];
    if (turn.model && turn.model !== "agent-default") args.push("-c", "model=" + JSON.stringify(turn.model));
    if (turn.effort) args.push("-c", "model_reasoning_effort=" + JSON.stringify(turn.effort));
    return [...args, "acp", "serve"];
  },
  elicitationForm: true, restartOnMcpChange: true,
  allowsAlone: (_id, turn) => (turn.approvalModeNow?.() ?? turn.approvalMode) === "full",
  isDecisionRequest: tool => /AskUserQuestion|ExitPlanMode/i.test(tool.title ?? tool.name ?? ""),
  loginNote: "Run traecli and sign in with your personal or enterprise account.",
  skipsAuthenticate: () => true, pickAuthMethod: () => null, authFailure: "fail",
  isAuthenticated: env => nativeCredentials("traeAgent", env),
};

export const TraeCnDriver = createAcpDriver(traeSupport);
