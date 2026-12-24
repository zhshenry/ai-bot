import fs from "node:fs";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

function readableConfig(name) {
  const windows = process.platform === "win32";
  const fd = fs.openSync(name, windows ? "r" : fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
  try {
    if (!fs.fstatSync(fd).isFile()) return false;
    if (!windows) return true;
    // Windows lacks O_NOFOLLOW. Only EINVAL identifies a non-link in the readlink probe.
    try {
      fs.readlinkSync(name);
      return false;
    } catch (error) {
      if (error.code !== "EINVAL") throw error;
      return true;
    }
  } finally {
    fs.closeSync(fd);
  }
}

export async function configureEnterpriseChild(env, {config, fallback, log, wait = sleep,
  platform = process.platform, file = readableConfig}) {
  const key = "AI_BOT_ENTERPRISE_CONNECTOR_CONFIG";
  for (const name of Object.keys(env)) if (name.toUpperCase() === key) delete env[name];
  const managed = config?.trim();
  const target = managed || fallback;
  if (!target) return;
  const source = managed ? "managed" : "fallback";
  const delays = [100, 250, 500, 1000];
  for (let attempt = 1; ; attempt++) {
    let status = "invalid path", code = "INVALID_PATH";
    if (!/^[\\/]{2}/.test(target) && (platform === "win32" ? /^[a-z]:[\\/]/i.test(target) : target.startsWith("/"))) {
      try {
        const valid = file(target);
        status = valid ? "configured" : "invalid file";
        code = valid ? "OK" : "NOT_FILE";
      } catch (error) {
        code = ["ENOENT", "EACCES", "EPERM", "EBUSY", "ENOTDIR"].includes(error.code) ? error.code : "IO_ERROR";
        status = code === "ENOENT" ? "missing" : "unreadable";
      }
    }
    const delay = code === "ENOENT" ? delays[attempt - 1] : undefined;
    log?.(`Enterprise connector configuration: ${status} stage=desktop source=${source} attempt=${attempt} code=${code} next=${delay ?? "final"} probe=handle`);
    if (status === "configured") break;
    if (!delay) return status;
    await wait(delay);
  }
  env[key] = target;
  if (platform === "win32") {
    for (const name of Object.keys(env)) if (name.toUpperCase() === "NODE_USE_SYSTEM_CA") delete env[name];
    env.NODE_USE_SYSTEM_CA = "1";
  }
  return "configured";
}

export function serverChildLaunch({ resourcesPath, userData, sourceRoot, env = process.env, exists = fs.existsSync }) {
  if (sourceRoot) return { entry: path.join(sourceRoot, "server", "dev-server.ts"), compileCacheDir: null };
  const serverDir = path.join(resourcesPath, "server");
  const bootstrap = path.join(serverDir, "desktop-entry.mjs");
  if (!exists(bootstrap)) return { entry: path.join(serverDir, "index.js"), compileCacheDir: null };
  const pathChangesEachLaunch = Boolean(env.APPIMAGE) || resourcesPath.includes("/AppTranslocation/");
  return {
    entry: bootstrap,
    compileCacheDir: pathChangesEachLaunch ? null : path.join(userData, "server-compile-cache"),
  };
}
