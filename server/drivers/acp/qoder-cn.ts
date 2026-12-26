import { isAbsolute } from "node:path";
import { stripVTControlCharacters } from "node:util";
import type { ModelCatalog } from "../../contracts.ts";
import { findCliCandidates, whichWin } from "../../env-path.ts";
import { nativeCredentials } from "../../native-cli-account.ts";
import { execCli } from "../../procs.ts";
import { createAcpDriver, type AcpSupport } from "./core.ts";

function label(text: string) { return text.replace(/\s*\(default\)$/i, "").trim(); }

export function parseQoderModels(text: string): ModelCatalog {
  const options: ModelCatalog["options"] = [];
  for (const line of stripVTControlCharacters(text).split(/\r?\n/)) {
    const name = label(line.replace(/^\s*[*•-]\s+/, "").trim());
    if (!name || /(?:…|\.\.\.|^(?:warn(?:ing)?|error|models?|available models?)\b)/i.test(name)) continue;
    const match = /^(.+?)\s+\(([\w][\w./:-]*)\)$/.exec(name);
    const id = match?.[2] ?? name;
    if (/^[\w][\w./:-]{0,179}$/.test(id) && !options.some(option => option.id === id)) {
      options.push({id, label: match?.[1] ?? name});
    }
  }
  if (!options.length) options.push({id:"auto",label:"Auto"});
  return { default: options.some(option => option.id === "auto") ? "auto" : options[0].id, options };
}

export const qoderSupport: AcpSupport = {
  driverKind: "qoderCnAgent", displayName: "Qoder CN", defaultCli: "qoderclicn", nativeSource: "qodercn.acp",
  models: parseQoderModels("auto"),
  resolveModels(env, config) {
    return new Promise<ModelCatalog>(resolve => execCli(config.cli, ["--list-models"], {env, timeout:8000, maxBuffer:256 * 1024},
      (err, stdout) => resolve(parseQoderModels(err ? "" : stdout))));
  },
  resolveTurnModel(model, _env, catalog) {
    if (!model || model === "agent-default") return "auto";
    if (catalog.options.some(option => option.id === model)) return model;
    const matches = catalog.options.filter(option => label(option.label ?? option.id) === label(model));
    return matches.length === 1 ? matches[0].id : model;
  },
  selectModel: { configId: "model", agentDefault: "auto", allowLegacy: true },
  install: {
    command: {win32:"irm https://qoder.com.cn/install.ps1 | iex",linux:"curl -fsSL https://qoder.com.cn/install | bash"},
    docsUrl:"https://qoder.com.cn/", signInCommand:"qoderclicn",
  },
  credentialEnv:["QODERCN_PERSONAL_ACCESS_TOKEN"],
  spawnArgs: () => ["--acp"],
  applyTurnEnv(env, {mcpServers}) {
    for (let i=mcpServers.length-1;i>=0;i--) {
      const server=mcpServers[i];
      if (!("command" in server) || isAbsolute(server.command)) continue;
      const command=process.platform === "win32" ? whichWin(server.command,env) : findCliCandidates(server.command,env.PATH)[0];
      if (command && isAbsolute(command)) server.command=command;
      else {
        mcpServers.splice(i,1);
        console.warn("Qoder CN skipped an MCP server without a resolvable executable.");
      }
    }
  },
  elicitationForm: true, restartOnMcpChange: true,
  allowsAlone: (_id,turn) => (turn.approvalModeNow?.() ?? turn.approvalMode) === "full",
  isDecisionRequest: tool => /AskUserQuestion|ExitPlanMode/i.test(tool.title ?? tool.name ?? ""),
  loginNote: "Run qoderclicn and use /login, or configure QODERCN_PERSONAL_ACCESS_TOKEN.",
  skipsAuthenticate: () => true, pickAuthMethod: () => null, authFailure: "fail",
  isAuthenticated: env => nativeCredentials("qoderCnAgent", env),
};

export const QoderCnDriver = createAcpDriver(qoderSupport);
