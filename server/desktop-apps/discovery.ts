import { readFileSync, readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { DESKTOP_APPS, type DesktopAppDiscovery, type DesktopAppId } from "../../shared/desktop-apps.ts";
import { desktopArchiveIsFile } from "../native-desktop.ts";

const VERSION = /^\d+\.\d+\.\d+(?:-[\w.-]+)?$/;
const file = (path: string) => { try { return statSync(path).isFile(); } catch { return false; } };
function versions(root: string): string[] {
  try { return readdirSync(root, { withFileTypes: true }).filter(entry => entry.isDirectory() && VERSION.test(entry.name)).map(entry => entry.name).sort((a, b) => b.localeCompare(a, undefined, { numeric: true })); }
  catch { return []; }
}
function productVersion(root: string, officeAce = false): string | undefined {
  const path = officeAce ? join(root, ".office-claw-release.json") : join(root, "resources", "app", "product.json");
  try {
    if (statSync(path).size > 1024 * 1024) return;
    const value: unknown = JSON.parse(readFileSync(path, "utf8"));
    if (!value || typeof value !== "object") return;
    const product = value as { name?: string; version?: unknown; appVersion?: unknown };
    const version = officeAce ? product.name === "OfficeAce" && product.version : product.appVersion;
    return typeof version === "string" && VERSION.test(version) ? version : undefined;
  } catch { return; }
}

export function discoverDesktopApp(id: DesktopAppId, env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): DesktopAppDiscovery {
  const out: DesktopAppDiscovery = { id, supported: platform === "win32" && !["AI_BOT_CLOUD_ROLE", "AI_BOT_CLOUD_MACHINE_ID", "AI_BOT_CLOUD_ADMIN_URL", "AI_BOT_CLOUD_BOOTSTRAP_SECRET", "AI_BOT_CLOUD_TEAM_ID"].some(key => env[key] !== undefined), installations: [] };
  if (!out.supported) return out;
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
      for (const version of versions(directory)) append(join(directory, version), "WorkBuddy-app.exe", version, "directory");
      append(base, "WorkBuddy-app.exe");
    } else if (id === "qoder-cn-desktop") {
      const directory = join(base, ".qoder-versions");
      for (const version of versions(directory)) append(join(directory, version), "Qoder CN.exe", version, "directory");
      append(base, "Qoder CN.exe");
    } else if (id === "codeai-desktop") append(base, "CodeAI.exe");
    else if (id === "officeace-desktop") {
      const version = productVersion(base, true);
      if (version && file(join(base, "OfficeAceServiceHost.exe"))) append(base, "OfficeAce.exe", version, "product");
    } else append(base, "Trae CN.exe", productVersion(base), "product");
  }
  return out;
}
