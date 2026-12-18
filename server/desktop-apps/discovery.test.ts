import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { DESKTOP_APPS } from "../../shared/desktop-apps.ts";
import { discoverDesktopApp } from "./discovery.ts";

let root: string, env: NodeJS.ProcessEnv;
const put = (path: string, text = "owned fixture executable") => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, text); return path; };
const install = (path: string) => { put(join(dirname(path), "resources", path.endsWith("Trae CN.exe") ? "app/package.json" : "app.asar"), "owned fixture application"); return put(path); };
const programs = () => join(env.LOCALAPPDATA!, "Programs");
beforeEach(() => { root = mkdtempSync(join(tmpdir(), "aibot-desktop-apps-")); env = { USERPROFILE: root, LOCALAPPDATA: join(root, "Local"), ProgramFiles: join(root, "ProgramFiles"), "ProgramFiles(x86)": join(root, "ProgramFiles-x86") }; });
afterEach(() => rmSync(root, { recursive: true, force: true }));

it("finds WorkBuddy's actual versioned Desktop executable, sorted numerically", () => {
  const base = join(programs(), "WorkBuddy", "versions");
  const latest = install(join(base, "5.12.10", "WorkBuddy-app.exe"));
  const old = install(join(base, "5.12.2", "WorkBuddy-app.exe"));
  install(join(base, "not-a-version", "WorkBuddy-app.exe"));
  mkdirSync(join(base, "99.0.0"));
  expect(discoverDesktopApp("workbuddy-desktop", env, "win32").installations).toEqual([
    { executable: latest, version: "5.12.10", versionSource: "directory" }, { executable: old, version: "5.12.2", versionSource: "directory" },
  ]);
});

it("reports TRAE product version instead of its VS Code base version without reading user data", () => {
  const base = join(programs(), "Trae CN");
  const executable = install(join(base, "Trae CN.exe"));
  const metadata = put(join(base, "resources", "app", "product.json"), JSON.stringify({ appVersion: "3.4.25", version: "1.107.1" }));
  const sentinel = put(join(root, "Roaming", "Trae CN", "User", "globalStorage", "state.vscdb"), "PRIVATE_SENTINEL");
  expect(discoverDesktopApp("trae-cn-desktop", env, "win32").installations).toEqual([{ executable, version: "3.4.25", versionSource: "product" }]);
  expect(readFileSync(metadata, "utf8")).toContain('"appVersion":"3.4.25"');
  expect(readFileSync(sentinel, "utf8")).toBe("PRIVATE_SENTINEL");
});

it.each(["malformed", JSON.stringify({ version: "1.107.1" }), JSON.stringify({ appVersion: { untrusted: true } }), " ".repeat(1024 * 1024 + 1)])("keeps an unknown product version when metadata is invalid (%#)", value => {
  const base = join(programs(), "Trae CN"), executable = install(join(base, "Trae CN.exe"));
  put(join(base, "resources", "app", "product.json"), value);
  expect(discoverDesktopApp("trae-cn-desktop", env, "win32").installations).toEqual([{ executable }]);
});

it("finds current and older Qoder CN installations without choosing an active process", () => {
  const base = join(programs(), "Qoder CN");
  const latest = install(join(base, ".qoder-versions", "0.6.2", "Qoder CN.exe"));
  const old = install(join(base, ".qoder-versions", "0.6.1", "Qoder CN.exe"));
  put(join(base, "Qoder CN.exe"));
  expect(discoverDesktopApp("qoder-cn-desktop", env, "win32").installations).toEqual([
    { executable: latest, version: "0.6.2", versionSource: "directory" }, { executable: old, version: "0.6.1", versionSource: "directory" },
  ]);
});

it("also checks system-wide installs and removes duplicate roots", () => {
  env["ProgramFiles(x86)"] = env.ProgramFiles;
  const executable = install(join(env.ProgramFiles!, "WorkBuddy", "WorkBuddy-app.exe"));
  expect(discoverDesktopApp("workbuddy-desktop", env, "win32").installations).toEqual([{ executable }]);
});

it("finds the CodeAI Desktop installation without accepting a standalone runtime as the app", () => {
  const base = join(programs(), "CodeAI"); put(join(base, "CodeAI.exe"));
  put(join(base, "resources", "agent-runtime", "codeai-agent.cjs"));
  expect(discoverDesktopApp("codeai-desktop", env, "win32").installations).toEqual([]);
  const executable = install(join(base, "CodeAI.exe"));
  expect(discoverDesktopApp("codeai-desktop", env, "win32").installations).toEqual([{ executable }]);
});

it("does not substitute CLI, SOLO, QoderWork or international app installations", () => {
  for (const [folder, executable] of [["WorkBuddy", "codebuddy.exe"], ["TRAE SOLO CN", "TRAE SOLO CN.exe"], ["QoderWork CN", "QoderWork CN.exe"], ["Qoder", "Qoder.exe"]]) put(join(programs(), folder, executable));
  for (const app of DESKTOP_APPS) expect(discoverDesktopApp(app.id, env, "win32").installations).toEqual([]);
});

it.each(["AI_BOT_CLOUD_ROLE", "AI_BOT_CLOUD_MACHINE_ID", "AI_BOT_CLOUD_ADMIN_URL", "AI_BOT_CLOUD_BOOTSTRAP_SECRET", "AI_BOT_CLOUD_TEAM_ID"])("does not inspect a cloud host when %s is set", key => {
  install(join(programs(), "WorkBuddy", "WorkBuddy-app.exe"));
  expect(discoverDesktopApp("workbuddy-desktop", { ...env, [key]: "" }, "win32")).toEqual({ id: "workbuddy-desktop", supported: false, installations: [] });
});

it.each(["linux", "darwin"] as const)("does not report Windows sources on %s", platform => {
  install(join(programs(), "WorkBuddy", "WorkBuddy-app.exe"));
  expect(discoverDesktopApp("workbuddy-desktop", env, platform)).toMatchObject({ supported: false, installations: [] });
});

it("returns installation evidence without inventing an account or connected state", () => {
  install(join(programs(), "WorkBuddy", "WorkBuddy-app.exe"));
  const result = discoverDesktopApp("workbuddy-desktop", env, "win32");
  expect(Object.keys(result).sort()).toEqual(["id", "installations", "supported"]);
});

it("ignores pending Qoder updates and incomplete Desktop packages until the real application is ready", () => {
  const base = join(programs(), "Qoder CN", ".qoder-versions", "0.6.2");
  put(join(base, "Qoder CN.exe")); put(join(base, "resources", "app.asar.qoder-pending"));
  expect(discoverDesktopApp("qoder-cn-desktop", env, "win32").installations).toEqual([]);
  put(join(programs(), "WorkBuddy", "versions", "5.12.2", "WorkBuddy-app.exe"));
  put(join(programs(), "Trae CN", "Trae CN.exe"));
  for (const app of DESKTOP_APPS) expect(discoverDesktopApp(app.id, env, "win32").installations).toEqual([]);
  put(join(base, "resources", "app.asar"));
  expect(discoverDesktopApp("qoder-cn-desktop", env, "win32").installations).toHaveLength(1);
});

it("checks the OfficeAce release manifest and companion service before exposing the installation", () => {
  const folder = join(programs(), "OfficeAce"), executable = install(join(folder, "OfficeAce.exe"));
  const find = () => discoverDesktopApp("officeace-desktop", env, "win32").installations;
  put(join(folder, ".office-claw-release.json"), JSON.stringify({ name: "OfficeAce", version: "1.11.0" }));
  expect(find()).toEqual([]);
  put(join(folder, "OfficeAceServiceHost.exe"));
  expect(find()).toEqual([{ executable, version: "1.11.0", versionSource: "product" }]);
  put(join(folder, ".office-claw-release.json"), JSON.stringify({ name: "WeClaw", version: "1.11.0" }));
  expect(find()).toEqual([]);
});
