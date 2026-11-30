import fs from "node:fs";
import path from "node:path";
const copyEnvironmentValue = (source, target, names) => {
  const entries = Object.entries(source);
  for (const name of names) {
    const found = entries.find(([key]) => key.toLowerCase() === name.toLowerCase());
    if (found) target[found[0]] = found[1];
  }
};

/** An allowlist of OS process plumbing: every TUNNEL_*, CF_*, CLOUDFLARED_*, proxy, config and secret variable is stripped. */
export function minimalCloudflaredEnvironment(
  environment = process.env,
  platform = process.platform,
) {
  const minimal = {};
  copyEnvironmentValue(environment, minimal, ["PATH"]);
  if (platform === "win32") {
    copyEnvironmentValue(environment, minimal, ["SystemRoot", "WINDIR", "TEMP", "TMP"]);
  }
  return minimal;
}

export function stagedCloudflaredPath({ appPath, platform = process.platform, arch = process.arch } = {}) {
  const executable = platform === "win32" ? "cloudflared.exe" : "cloudflared";
  return path.join(String(appPath ?? ""), ".aibot-scratch/build/native", "cloudflared", `${platform}-${arch}`, executable);
}

/** Packaged apps trust only the connector shipped in Resources. */
export function resolveCloudflaredBinary({
  isPackaged,
  resourcesPath,
  appPath,
  platform = process.platform,
  arch = process.arch,
  environment = process.env,
  exists = fs.existsSync,
} = {}) {
  const executable = platform === "win32" ? "cloudflared.exe" : "cloudflared";
  const bundled = path.join(String(resourcesPath ?? ""), "cloudflared", executable);
  if (isPackaged) return exists(bundled) ? bundled : null;

  const override = environment.AI_BOT_CLOUDFLARED_PATH?.trim();
  if (override) return path.isAbsolute(override) && exists(override) ? override : null;

  const staged = stagedCloudflaredPath({ appPath, platform, arch });
  if (exists(staged)) return staged;
  const pathEntry = Object.entries(environment).find(([name]) => name.toLowerCase() === "path");
  const pathValue = pathEntry?.[1];
  if (!pathValue) return null;
  const delimiter = platform === "win32" ? ";" : ":";
  for (const directory of pathValue.split(delimiter)) {
    if (!directory || !path.isAbsolute(directory)) continue;
    const candidate = path.join(directory, executable);
    if (exists(candidate)) return candidate;
  }
  return null;
}

