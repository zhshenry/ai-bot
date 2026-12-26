import { readFileSync, readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { DESKTOP_APPS, type DesktopAppDiscovery, type DesktopAppId } from "../../shared/desktop-apps.ts";
import { desktopArchiveIsFile } from "../native-desktop.ts";
import { activeConnector } from "../connector-packages/runtime.ts";
import { runAdapter } from "../connector-packages/adapter.ts";
import { localConnectorAllows } from "./connector.ts";

const VERSION = /^\d+\.\d+\.\d+(?:-[\w.-]+)?$/;
const file = (path: string) => { try { return statSync(path).isFile(); } catch { return false; } };
function versions(root: string, id: "workbuddy-desktop" | "qoder-cn-desktop") {
  let entries;
  try { entries = readdirSync(root, { withFileTypes: true }); } catch { return []; }
  const folders = entries.filter(entry => entry.isDirectory() && /^(?:app-|v)?\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(entry.name)).map(entry => entry.name);
  if (!folders.length) return [];
  const selected = runAdapter(id, "versionFolders", folders);
  if (selected !== undefined && (!Array.isArray(selected) || selected.length !== folders.length)) throw new Error("Invalid version list");
  return folders.flatMap((folder, index) => {
    const version = selected === undefined ? VERSION.test(folder) ? folder : null : selected[index];
    if (version === null) return [];
    if (typeof version !== "string" || !VERSION.test(version) || version !== folder.replace(/^(?:app-|v)/, "")) throw new Error("Invalid directory version");
    return [{ folder, version }];
  }).sort((a, b) => b.version.localeCompare(a.version, undefined, { numeric: true }));
}
function codeAIVersion(root: string): string | undefined {
  for (const name of ["app.asar/package.json", "app/package.json", "app/product.json"]) try {
    const path = join(root, "resources", name);
    if (statSync(path).size > 1024 * 1024) continue;
    const product = JSON.parse(readFileSync(path, "utf8"));
    const version = product.appVersion ?? product.version;
    if (typeof version === "string" && VERSION.test(version)) return version;
  } catch {}
}
function productVersion(root: string, id: "officeace-desktop" | "trae-cn-desktop"): string | undefined {
  const officeAce = id === "officeace-desktop";
  const path = officeAce ? join(root, ".office-claw-release.json") : join(root, "resources", "app", "product.json");
  try {
    if (statSync(path).size > 1024 * 1024) return;
    const value: unknown = JSON.parse(readFileSync(path, "utf8"));
    if (!value || typeof value !== "object") return;
    const product = value as { name?: string; version?: unknown; appVersion?: unknown };
    if (officeAce && product.name !== "OfficeAce") return;
    const config = activeConnector(id)?.config;
    const fields = config && "source" in config && config.versionFields || (officeAce ? ["version"] as const : ["appVersion"] as const);
    const candidates = fields.flatMap(key => {
      const value = product[key];
      return typeof value === "string" && /^v?\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(value) ? [{ key, value }] : [];
    });
    const mapped = runAdapter(id, "productVersion", candidates);
    if (mapped !== undefined) {
      if (typeof mapped === "string" && VERSION.test(mapped) && candidates.some(entry => entry.value.replace(/^v/, "") === mapped)) return mapped;
      return;
    }
    return candidates.find(entry => VERSION.test(entry.value))?.value;
  } catch { return; }
}

export function discoverDesktopApp(id: DesktopAppId, env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): DesktopAppDiscovery {
  const out: DesktopAppDiscovery = { id, supported: platform === "win32" && !["AI_BOT_CLOUD_ROLE", "AI_BOT_CLOUD_MACHINE_ID", "AI_BOT_CLOUD_ADMIN_URL", "AI_BOT_CLOUD_BOOTSTRAP_SECRET", "AI_BOT_CLOUD_TEAM_ID"].some(key => env[key] !== undefined), installations: [] };
  if (!out.supported || !localConnectorAllows(id, "discover")) return out;
  const home = env.USERPROFILE || env.HOME || homedir();
  const local = env.LOCALAPPDATA || join(home, "AppData", "Local");
  const app = DESKTOP_APPS.find(app => app.id === id)!;
  const roots = [join(local, "Programs"), env.ProgramFiles, env["ProgramFiles(x86)"]].filter((root): root is string => !!root);
  const seen = new Set<string>();
  const append = (root: string, executable: string, version?: string, versionSource?: "directory" | "product") => {
    const path = join(root, executable), key = resolve(path).toLowerCase();
    const complete = id === "trae-cn-desktop" ? file(join(root, "resources", "app", "package.json")) : desktopArchiveIsFile(join(root, "resources", "app.asar"));
    if (!seen.has(key) && file(path) && complete) { seen.add(key); out.installations.push({ executable: path, ...(version ? { version, versionSource } : {}) }); }
  };
  for (const root of roots) {
    const base = join(root, app.directory);
    if (id === "workbuddy-desktop") {
      const directory = join(base, "versions");
      for (const { folder, version } of versions(directory, id)) append(join(directory, folder), "WorkBuddy-app.exe", version, "directory");
      append(base, "WorkBuddy-app.exe");
    } else if (id === "qoder-cn-desktop") {
      const directory = join(base, ".qoder-versions");
      for (const { folder, version } of versions(directory, id)) append(join(directory, folder), "Qoder CN.exe", version, "directory");
      append(base, "Qoder CN.exe");
    } else if (id === "codeai-desktop") append(base, "CodeAI.exe", codeAIVersion(base), "product");
    else if (id === "officeace-desktop") {
      const version = productVersion(base, id);
      if (version && file(join(base, "OfficeAceServiceHost.exe"))) append(base, "OfficeAce.exe", version, "product");
    } else append(base, "Trae CN.exe", productVersion(base, id), "product");
  }
  return out;
}
