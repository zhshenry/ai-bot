import { CLI_DEFAULT_MODEL, GROK_BUILD_CLI_VERSION, isNativeConnection, nativeApp, nativeCli } from "../shared/native-cli.ts";
import type { AnyProviderDriver, DriverCreateInput, ModelCatalog, ProviderAdapter, ProviderInstance, ProviderSnapshot, SendTurnInput, TextGenerationOptions } from "./contracts.ts";
import { ClaudeDriver } from "./drivers/claude.ts";
import { withClaudeSdk } from "./drivers/claude-native-sdk.ts";
import { cliVersionProbe } from "./cli-version-probe.ts";
import { nativeCliConfig } from "./native-cli-config.ts";
import { nativeCliEnvironment } from "./native-cli-environment.ts";
import { bundledEngineCatalog } from "./model-manifest/bundled.ts";

export function usesNativeCli(driver: AnyProviderDriver, config: unknown): boolean {
  return driver.metadata.nativeConfig === true && isNativeConnection(driver.driverKind, config);
}

function probeEnvironment(environment: Record<string, string>) {
  const env = nativeCliEnvironment(environment);
  for (const key of Object.keys(env)) if (/KEY|TOKEN|PASSWORD|SECRET|AUTHORIZATION/i.test(key)) delete env[key];
  return env;
}

export async function createNativeCliInstance(input: DriverCreateInput<{ cli: string }>, driver: AnyProviderDriver,
  driverFor: (kind: string) => AnyProviderDriver | undefined): Promise<ProviderInstance> {
  let selected = driver;
  if (driver.driverKind === "cursorAgent" && input.config.cli) {
    const probe = await cliVersionProbe(input.config.cli)(probeEnvironment(input.environment));
    if ("version" in probe && GROK_BUILD_CLI_VERSION.test(probe.version)) {
      const grok = driverFor("grokAgent");
      if (!grok) throw new Error("Grok Build 2.x needs the Grok CLI driver. Check this installation.");
      selected = grok;
    }
  }
  const created = await selected.create({ ...input, config: selected.decodeConfig(input.config) });
  const instance = withNativeCli(input.nativeConfig && selected === ClaudeDriver ? withClaudeSdk(created, input.config.cli, input.environment) : created, input, selected);
  return selected === driver ? instance : new Proxy(instance, {
    get(target, key) { return key === "driverKind" ? driver.driverKind : Reflect.get(target, key, target); },
  });
}

export function withNativeCli(instance: ProviderInstance, input: DriverCreateInput<{ cli: string }>, driver: AnyProviderDriver): ProviderInstance {
  const definition = nativeCli(instance.driverKind)!;
  const environment = () => nativeCliEnvironment(input.environment);
  const info = () => nativeCliConfig(definition.driverKind, environment());
  const readVersion = cliVersionProbe(input.config.cli);
  let snapshot = async (): Promise<ProviderSnapshot> => {
    if (!input.config.cli) return { state: "unavailable", reason: `${nativeApp(input.instanceId)?.name ?? definition.name} was not found. Install its program, then check again.` };
    const env = probeEnvironment(input.environment);
    const probe = await readVersion(env);
    if (!("version" in probe)) return { state: "unavailable", reason: probe.reason };
    if (driver.metadata.cliVersion && !driver.metadata.cliVersion.test(probe.version)) {
      return { state: "unavailable", version: probe.version, notEngineCli: true, reason: `The configured executable is not ${definition.name}.` };
    }
    const config = info();
    return config.state === "missing"
      ? { state: "unavailable", version: probe.version, reason: `No local ${definition.name} configuration was found. Configure its CLI, then check again.` }
      : { state: "available", version: probe.version };
  };
  let previous: ModelCatalog | undefined, previousConfig: string | undefined, catalog: ModelCatalog;
  let listedSource: ModelCatalog | undefined, listedConfig: string | undefined;
  const readModels = instance.refreshModels?.bind(instance);
  const sourceText = instance.generateText?.bind(instance), sourceMemoryText = instance.generateMemoryText?.bind(instance);
  const refreshModels = readModels && (async () => {
    if (!input.config.cli) throw new Error(`${nativeApp(input.instanceId)?.name ?? definition.name} was not found. Check its installation before reading models.`);
    const before = instance.models, config = JSON.stringify(info());
    await readModels();
    if (instance.models !== before && JSON.stringify(info()) === config) {
      listedSource = instance.models;listedConfig = config;
    }
  });
  const models = () => {
    const source = instance.models, config = info(), configKey = JSON.stringify(config);
    if (source !== previous || configKey !== previousConfig) {
      previous = source;previousConfig = configKey;
      const custom = driver.metadata.access === "custom";
      const options = source === listedSource && configKey === listedConfig
        ? source.options.filter((option) => option.id !== CLI_DEFAULT_MODEL && (option.source === "cli" || option.local
          || (option.source === "config" && definition.driverKind !== "claudeAgent"))) : [];
      const configured = (config.models ?? []).map((model) => ({ ...model, custom: true, source: "config" as const,
        ...options.find((option) => option.id === model.id) }));
      catalog = { default: CLI_DEFAULT_MODEL, options: [
        { id: CLI_DEFAULT_MODEL, label: "Follow CLI", ...(custom ? { custom: true } : {}) },
        ...configured,
        ...options.filter((option) => !configured.some((model) => model.id === option.id)),
      ].map((option) => ({ ...option, custom: custom || Boolean("local" in option && option.local) })) };
      if (definition.driverKind === "claudeAgent") {
        catalog.referenceOptions = bundledEngineCatalog("claude").options
          .filter((option) => !catalog.options.some((model) => model.id === option.id))
          .map(({ id, label }) => ({ id, label }));
      }
    }
    return catalog!;
  };
  const modelFor = (selected?: string) => {
    const config = info();
    const model = !selected || selected === CLI_DEFAULT_MODEL ? config.defaultModel : selected;
    return definition.driverKind === "codex" && model && !model.includes("::") && config.provider && config.provider !== "openai"
      ? `${config.provider}::${model}` : model;
  };
  const turnFor = (turn: SendTurnInput) => {
    if (turn.nativeExistingThread && (!input.nativeConfig || turn.sessionReset || turn.resumeCursor !== turn.nativeExistingThread.id || !turn.model)) throw new Error("Native continuation requires the exact bound session and original model.");
    return turn.codexExistingThread || turn.nativeExistingThread ? turn : turn.model === CLI_DEFAULT_MODEL
      ? { ...turn, model: modelFor(), variant: undefined } : { ...turn, model: modelFor(turn.model) };
  };
  const generation = (options?: TextGenerationOptions): TextGenerationOptions => ({ ...options, model: modelFor(options?.model) });
  let generateText = sourceText && ((prompt: string, options?: TextGenerationOptions) => sourceText(prompt, generation(options)));
  let generateMemoryText = sourceMemoryText && ((prompt: string, options?: TextGenerationOptions) => sourceMemoryText(prompt, generation(options)));
  const sourceAdapter = instance.adapter;
  let adapter: ProviderAdapter = { ...sourceAdapter, prestart: undefined, sendTurn: (turn) => sourceAdapter.sendTurn(turnFor(turn)) };
  return new Proxy(instance, {
    get(target, key) {
      if (key === "nativeConfig") return info;
      if (key === "models") return models();
      if (key === "refreshModels") return refreshModels;
      if (key === "modelsUnconfirmed") return Boolean(refreshModels) && (!listedSource || listedConfig !== JSON.stringify(info()) || target.modelsUnconfirmed === true);
      if (key === "snapshot") return snapshot;
      if (key === "adapter") return adapter;
      if (key === "startAuthentication" || key === "getAuthentication" || key === "completeAuthentication" || key === "cancelAuthentication" || key === "signOut") return undefined;
      if (key === "generateText") return generateText;
      if (key === "generateMemoryText") return generateMemoryText;
      return Reflect.get(target, key, target);
    },
    set(target, key, value) {
      if (key === "snapshot") { snapshot = value;return true; }
      if (key === "adapter") { adapter = value;return true; }
      if (key === "generateText") { generateText = value;return true; }
      if (key === "generateMemoryText") { generateMemoryText = value;return true; }
      return Reflect.set(target, key, value, target);
    },
  });
}
