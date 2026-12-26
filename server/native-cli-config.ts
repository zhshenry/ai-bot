import { readFileSync, readdirSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { parse as parseYaml } from "yaml";
import { hermesDirectory, nativeCredentials } from "./native-cli-account.ts";
import { parseToml } from "./toml-lite.ts";
import type { NativeCliConfigInfo, NativeCliKind } from "../shared/native-cli.ts";
import { CLAUDE_MODEL_ID, claudeModelExtras } from "./drivers/claude-model-extras.ts";

const object = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const text = (value: unknown): string | undefined => typeof value === "string" && value.trim() && value.length < 512 && !/[\r\n\0]/.test(value) ? value.trim() : undefined;

function dshRoute(patches:unknown) {
  if (!Array.isArray(patches)) return;
  for(const id of ["acp","agent-default-model"]){
    const row=patches.findLast(p=>p?.id===id || p?.name==="@deepseek-ai/dsh-"+id);
    if(!row || row.disabled===true) continue;
    const route=row.config?.route ?? row.config;
    const model=route?.model;
    const pair=Array.isArray(model)?model:[route?.provider,model];
    if(pair.length===2 && pair.every(part=>text(part) && /^[\w.:/-]+$/.test(part))) return pair.join("/");
  }
}

function folder(value: string | undefined, home: string, fallback: string): string {
  const path = value?.trim();
  return !path ? join(home, fallback) : path === "~" ? home : path.startsWith("~/") || path.startsWith("~\\") ? join(home, path.slice(2)) : isAbsolute(path) ? path : resolve(path);
}

export function nativeCliConfig(kind: NativeCliKind, env: NodeJS.ProcessEnv): NativeCliConfigInfo {
  const home = env.HOME || env.USERPROFILE || homedir();
  const dirs: Record<NativeCliKind, string> = {
    claudeAgent: folder(env.CLAUDE_CONFIG_DIR, home, ".claude"),
    codex: folder(env.CODEX_HOME, home, ".codex"),
    grokAgent: folder(env.GROK_HOME, home, ".grok"),
    cursorAgent: folder(env.CURSOR_CONFIG_DIR, home, ".cursor"),
    piAgent: folder(env.PI_CODING_AGENT_DIR, home, ".pi/agent"),
    deepseekAgent: folder(env.DSH_HOME, home, ".dsh"),
    hermesAgent: kind === "hermesAgent" ? hermesDirectory(env) : "",
    traeAgent: folder(env.TRAECLI_HOME, home, ".trae"),
    qoderCnAgent: folder(env.QODERCN_CONFIG_DIR, env.QODERCN_CLI_HOME || home, ".qoder-cn"),
    workbuddyCodeAgent: folder(env.CODEBUDDY_CONFIG_DIR, home, ".codebuddy"),
  };
  const directory = dirs[kind];
  let found = false, unreadable = false;
  const scope = createHash("sha256");
  for (const [key, value] of Object.entries(env).sort(([a], [b]) => a.localeCompare(b))) {
    if (/MODEL|PROVIDER|BASE_URL|CONFIG_DIR|_HOME$/.test(key)) scope.update(`${key}=${value}\n`);
  }
  const read = (file: string, format: "json" | "toml" | "yaml" | "env" | "cordis" = "json") => {
    try {
      const path = isAbsolute(file) ? file : join(directory, file);
      const contents = readFileSync(path, "utf8");
      const stat = statSync(path);
      scope.update(`${path}:${stat.mtimeMs}:${stat.size}\n`);
      if(format==="cordis"){
        const model=dshRoute(parseYaml(contents,{customTags:[{tag:"tag:yaml.org,2002:js",resolve:()=>null}]}));
        if(model) found=true;
        return object({model});
      }
      if (format === "env") {
        const present = /^[ \t]*(?:export[ \t]+)?[A-Z][A-Z0-9_]*(?:KEY|TOKEN|URL|MODEL|PROVIDER)[A-Z0-9_]*[ \t]*=[ \t]*[^\s#]/m.test(contents);
        found ||= present;
        return {};
      }
      const parsed = object(format === "toml" ? parseToml(contents) : format === "yaml" ? parseYaml(contents) : JSON.parse(contents));
      found ||= Object.keys(parsed).length > 0;
      return parsed;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") unreadable = true;
      return {};
    }
  };
  let defaultModel: string | undefined, resolvedDefaultModel: string | undefined, provider: string | undefined;
  const models: NonNullable<NativeCliConfigInfo["models"]> = [];
  const addModel = (id: unknown, label?: unknown) => {
    const value = text(id);
    if (value && !models.some((model) => model.id === value)) models.push({ id: value, label: text(label) ?? value });
  };
  const hasEnv = (...names: string[]) => { found ||= names.some((name) => Boolean(env[name]?.trim())); };
  switch (kind) {
    case "claudeAgent": {
      const base = read("settings.json"), local = read("settings.local.json");
      const settings: Record<string, unknown> = { ...base, ...local, env: { ...object(base.env), ...object(local.env) } };
      read(".credentials.json");
      const state = directory === join(home, ".claude") ? read(join(home, ".claude.json")) : {};
      defaultModel = text(env.ANTHROPIC_MODEL) ?? text(object(settings.env).ANTHROPIC_MODEL) ?? text(settings.model);
      const configuredEnv = { ...env, ...object(settings.env) };
      const resolveModel = (id: string) => {
        const tier = /^(opus|sonnet|haiku)$/i.exec(id)?.[1]?.toUpperCase();
        return tier ? text(configuredEnv[`ANTHROPIC_DEFAULT_${tier}_MODEL`]) ?? id : id;
      };
      resolvedDefaultModel = defaultModel ? resolveModel(defaultModel) : undefined;
      for (const model of claudeModelExtras(settings, env).extras) addModel(resolveModel(model.id), model.label === model.id ? undefined : model.label);
      for (const tier of ["OPUS", "SONNET", "HAIKU"]) addModel(configuredEnv[`ANTHROPIC_DEFAULT_${tier}_MODEL`]);
      if (!configuredEnv.ANTHROPIC_BASE_URL && !configuredEnv.CLAUDE_CODE_USE_BEDROCK && !configuredEnv.CLAUDE_CODE_USE_VERTEX && !configuredEnv.CLAUDE_CODE_USE_FOUNDRY) {
        const cachedModels = (value: unknown, depth = 0) => {
          if (depth > 5 || !value || typeof value !== "object") return;
          const row = object(value), id = text(row.value) ?? text(row.id) ?? text(row.model);
          if (id && CLAUDE_MODEL_ID.test(id)) addModel(resolveModel(id), row.label ?? row.displayName);
          else for (const item of Object.values(value)) cachedModels(item, depth + 1);
        };
        cachedModels(state.additionalModelOptionsCache);
      }
      hasEnv("ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "CLAUDE_CODE_OAUTH_TOKEN", "ANTHROPIC_BASE_URL", "CLAUDE_CODE_USE_BEDROCK", "CLAUDE_CODE_USE_VERTEX", "CLAUDE_CODE_USE_FOUNDRY");
      break;
    }
    case "codex": {
      const config = read("config.toml", "toml");
      const profile = object(object(config.profiles)[text(config.profile) ?? ""]);
      const settings = { ...config, ...profile };
      provider = text(settings.model_provider);
      const model = text(settings.model);
      defaultModel = model && provider && provider !== "openai" ? `${provider}::${model}` : model;
      read("auth.json");hasEnv("OPENAI_API_KEY");
      break;
    }
    case "grokAgent": {
      const config = read("config.toml", "toml");read("auth.json");
      defaultModel = text(env.GROK_MODEL) ?? text(config.model) ?? text(object(config.models).default) ?? text(config.default_model);
      for (const [id, model] of Object.entries(object(config.model))) addModel(id, object(model).name);
      hasEnv("XAI_API_KEY", "GROK_API_KEY");
      break;
    }
    case "cursorAgent": {
      const config = read("cli-config.json");read("auth.json");read("credentials.json");
      defaultModel = text(config.model) ?? text(object(config.model).modelId) ?? text(config.defaultModel);
      hasEnv("CURSOR_API_KEY", "CURSOR_AUTH_TOKEN");
      break;
    }
    case "piAgent": {
      const settings = read("settings.json");read("auth.json");const catalog = read("models.json");
      provider = text(settings.defaultProvider);
      const model = text(settings.defaultModel);
      defaultModel = provider && model ? `${provider}/${model}` : undefined;
      for (const [id, entry] of Object.entries(object(catalog.providers))) {
        const entries = object(entry).models;
        if (Array.isArray(entries)) for (const row of entries) {
          const model = text(object(row).id);
          if (model) addModel(`${id}/${model}`, object(row).name);
        }
      }
      hasEnv("ANTHROPIC_API_KEY", "OPENAI_API_KEY", "OPENROUTER_API_KEY", "GEMINI_API_KEY", "DEEPSEEK_API_KEY", "GROQ_API_KEY");
      break;
    }
    case "deepseekAgent": {
      const routes=["profiles/acp/cordis.patch.yml","cordis.patch.yml","profiles/desktop/cordis.patch.yml"].map(file=>read(file,"cordis"));
      const config = read("config.yaml", "yaml");read(".credentials.yaml", "yaml");read(".env", "env");
      const profile = read("profiles/acp/config.yaml", "yaml");
      const configured = routes.find(route=>route.model)?.model ?? profile.model ?? config.model ?? config.default_model;
      defaultModel = Array.isArray(configured) && configured.length === 2 && configured.every((part) => text(part))
        ? configured.join("/") : text(configured);
      hasEnv("DEEPSEEK_API_KEY");
      break;
    }
    case "traeAgent": {
      const profile = env.TRAECLI_PROFILE?.trim();
      const config = { ...read("traecli.toml", "toml"), ...(profile && /^[\w-]+$/.test(profile) ? read(profile + ".traecli.toml", "toml") : {}) };
      defaultModel = text(config.model);
      found ||= nativeCredentials(kind, env);
      break;
    }
    case "qoderCnAgent":
    case "workbuddyCodeAgent": {
      const settings = read("settings.json");
      defaultModel = text(settings.model) ?? text(settings.unlistedChatModel);
      found ||= nativeCredentials(kind, env);
      break;
    }
    case "hermesAgent": {
      const config = read("config.yaml", "yaml");read("auth.json");read(".env", "env");
      const model = object(config.model);
      provider = text(model.provider) ?? text(config.provider);
      const name = text(env.HERMES_MODEL) ?? text(model.default) ?? text(model.model) ?? text(config.model);
      defaultModel = name?.includes(":") ? name : name && provider && provider !== "auto" && /^[\w.-]+$/.test(provider) ? `${provider}:${name}` : undefined;
      hasEnv("OPENAI_API_KEY", "OPENROUTER_API_KEY", "ANTHROPIC_API_KEY", "NOUS_API_KEY", "HERMES_MODEL", "DEEPSEEK_API_KEY");
      break;
    }
  }
  let directoryExists = false;
  try {
    directoryExists = statSync(directory).isDirectory();
    if (!found && directoryExists && readdirSync(directory).length > 0) {
      unreadable = true;
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") unreadable = true;
  }
  addModel(resolvedDefaultModel ?? defaultModel);
  return { directory, directoryExists, state: found ? "detected" : unreadable ? "unknown" : "missing", modelScope: scope.digest("hex"), ...(defaultModel ? { defaultModel } : {}), ...(resolvedDefaultModel && resolvedDefaultModel !== defaultModel ? { resolvedDefaultModel } : {}), ...(models.length ? { models } : {}), ...(provider ? { provider } : {}) };
}
