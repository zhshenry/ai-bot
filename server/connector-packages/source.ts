export const publicConnectorSource = {
  base: "https://raw.githubusercontent.com/zhshenry/ai_bot_connectors/main/dist/",
  keyId: "public-v1",
  publicKey: `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAcNhGYs3wRboNV7HEUwNWgAPbIQvUq37drPgA7oav1mk=
-----END PUBLIC KEY-----
`,
};

export function enterpriseConfigPath(env = process.env) {
  return env.AI_BOT_ENTERPRISE_CONNECTOR_CONFIG?.trim();
}

export function configuredConnectorSource(env = process.env) {
  if (process.platform === "win32" && process.arch === "x64" && env.AI_BOT_DESKTOP_PARENT === "1" && env.AI_BOT_STATIC_DIR)
    return JSON.stringify(publicConnectorSource);
  return env.AI_BOT_PUBLIC_CONNECTOR_SOURCE;
}
