import { cliVersion } from "../../shared/welink-cli-install.mjs";
import { execFile } from "node:child_process";
import { statSync } from "node:fs";
import { basename, delimiter, join } from "node:path";
import { promisify } from "node:util";
import { officeEnvironment } from "../native-office/cli.ts";
import type { CodeHubSite } from "../../shared/codehub.ts";

export class CodeHubError extends Error {}
export function component(selected?: string) {
  const name = "codehub-cli.exe";
  const npm = [process.env.APPDATA, process.env.LOCALAPPDATA].filter(Boolean).flatMap(base => {
    const dir = join(base!, "npm", "node_modules", "@codehub");
    return [join(dir, "codehub-cli-windows-amd64"), join(dir, "codehub-cli", "node_modules", "@codehub", "codehub-cli-windows-amd64")];
  });
  const paths = selected ? [selected] : [...(process.env.PATH ?? "").split(delimiter), ...npm].filter(dir => /^[a-z]:[\\/]/i.test(dir)).map(dir => join(dir, name));
  return paths.find(file => /^[a-z]:[\\/]/i.test(file) && basename(file).toLowerCase() === name && statSync(file, { throwIfNoEntry: false })?.isFile());
}

async function run(file: string, args: string[], signal: AbortSignal, timeout = 15000) {
  try {
    const { stdout } = await promisify(execFile)(file, args, { windowsHide: true, env: officeEnvironment(), signal, timeout, maxBuffer: 8 * 1024 * 1024, encoding: "utf8" });
    return stdout.trim();
  } catch (error) {
    const info = (error as { stderr?: string }).stderr ?? "";
    if (/\b401\b|not logged|unauthorized|未登录/i.test(info)) throw new CodeHubError("login");
    if (/\b403\b|forbidden/i.test(info)) throw new CodeHubError("denied");
    if (/\b404\b/i.test(info)) throw new CodeHubError("missing");
    throw new CodeHubError("unavailable");
  }
}
export type ReadCodeHub = (path: string) => Promise<unknown>;
export function codeHubCli(file: string, site: CodeHubSite, signal: AbortSignal, fixture?: string) {
  const command = async (args: string[]) => {
    if (!fixture) return run(file, args, signal);
    const result = await fetch(fixture, { method: "POST", redirect: "error", body: JSON.stringify(args), signal });
    if (!result.ok) throw new CodeHubError("unavailable");
    return result.text();
  };
  const read: ReadCodeHub = async path => {
    const raw = await command(["api", "GET", "/api/v4/" + path, "-H", "https://" + site]);
    try { return JSON.parse(raw); } catch { throw new CodeHubError("format"); }
  };
  return { read, version: async () => {
    const output = await command(["--version"]);
    try { return cliVersion(output); } catch { throw new CodeHubError("format"); }
  } };
}
