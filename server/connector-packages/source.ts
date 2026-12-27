export const enterpriseApplicationDomains = ["huawei.com"] as const;

export const publicCatalogChannel = "host-0.4";
export const unifiedChannel = "current";
export const publicConnectorSource = {
  base: `https://raw.githubusercontent.com/zhshenry/ai_bot_connectors/main/dist/${publicCatalogChannel}/`,
  keyId: "public-v1",
  publicKey: `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAcNhGYs3wRboNV7HEUwNWgAPbIQvUq37drPgA7oav1mk=
-----END PUBLIC KEY-----
`,
};

export function enterpriseConfigPath(env = process.env) {
  return env.AI_BOT_ENTERPRISE_CONNECTOR_CONFIG?.trim();
}

export function unifiedSource<T extends { kind?: string; base: string }>(source: T): T {
  if (source.kind === "enterprise" || source.base !== publicConnectorSource.base) return source;
  return { ...source, base: new URL("../" + unifiedChannel + "/", source.base).href };
}

export type EnterprisePreset = {
  mode: "openx"; base: string; keyId: string; publicKey: string; minimumSequence: number;
};

// The production build must never inherit the isolated test signing identity.
export const builtInEnterprise: EnterprisePreset = {
  mode: "openx",
  base: "https://openx.huawei.com/gitbook/project/8465/ai-bot/_book/production/",
  keyId: "enterprise-prod-v2",
  publicKey: `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAJeOQ6h9QDQn1eiCftK/pvSZQZg0IJyM0VBbYoarmMOI=
-----END PUBLIC KEY-----
`,
  minimumSequence: 4,
};

export function enterprisePreset(env: NodeJS.ProcessEnv = process.env, preset = builtInEnterprise) {
  if (env.AI_BOT_DESKTOP_PARENT === "1" && env.AI_BOT_STATIC_DIR && env.AI_BOT_ENTERPRISE_DISABLED !== "1"
    && !enterpriseConfigPath(env)) return preset;
}

export function configuredConnectorSource(env = process.env) {
  if (process.platform === "win32" && process.arch === "x64" && env.AI_BOT_DESKTOP_PARENT === "1" && env.AI_BOT_STATIC_DIR)
    return JSON.stringify(publicConnectorSource);
  return env.AI_BOT_PUBLIC_CONNECTOR_SOURCE;
}
