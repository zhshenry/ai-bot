import { cliVersion } from "../../shared/welink-cli-install.mjs";
import { execFile } from "node:child_process";
import { statSync } from "node:fs";
import { basename, delimiter, join } from "node:path";
import { promisify } from "node:util";
import { officeEnvironment } from "../native-office/cli.ts";
import { CODEHUB_USERNAME, isCodeHubSite, type CodeHubSite } from "../../shared/codehub.ts";
import { activeConnector, connectorAllows } from "../connector-packages/runtime.ts";
import { hasAdapter } from "../connector-packages/adapter.ts";

export class CodeHubError extends Error {}
export function codeHubEnabled() {
  const source = activeConnector("codehub");
  return source === undefined || (source?.config.service === "codehub" && connectorAllows("codehub", "read") && hasAdapter("codehub"));
}
export function codeHubAccess() {
  const source = activeConnector("codehub");
  return () => source === activeConnector("codehub") && codeHubEnabled();
}
export function component(selected?: string) {
  const name = "codehub-cli.exe";
  const npm = [process.env.APPDATA, process.env.LOCALAPPDATA].filter(Boolean).flatMap(base => {
    const dir = join(base!, "npm", "node_modules", "@codehub");
    return [join(dir, "codehub-cli-windows-amd64"), join(dir, "codehub-cli", "node_modules", "@codehub", "codehub-cli-windows-amd64")];
  });
  const paths = selected ? [selected] : [...(process.env.PATH ?? "").split(delimiter), ...npm].filter(dir => /^[a-z]:[\\/]/i.test(dir)).map(dir => join(dir, name));
  return paths.find(file => /^[a-z]:[\\/]/i.test(file) && basename(file).toLowerCase() === name && statSync(file, { throwIfNoEntry: false })?.isFile());
}

export function cliFailure(info: string) {
  if (/\bmfa[_ -]required\b|需要(?:进行)?(?: MFA|多因素)验证/i.test(info)) return "mfa_required";
  if (/\b(?:token|credentials?|login|session)[ _-](?:(?:has|have|is|are) )?expired\b|\bexpired (?:token|credentials?)\b|(?:登录|凭据|令牌)已?过期/i.test(info)) return "login_expired";
  if (/\b401\b|not logged|unauthorized|未登录|please run ['"\x60]?codehub-cli auth login/i.test(info)) return "login";
  if (/\b403\b|forbidden/i.test(info)) return "denied";
  if (/\b404\b/i.test(info)) return "missing";
  if (/no such host|ENOTFOUND|EAI_AGAIN|ECONNREFUSED|connection (?:was )?refused|network is unreachable|no route to host|dial tcp.*(?:timed out|i\/o timeout)|actively refused/i.test(info)) return "unavailable";
  if (/failed to (?:get|refresh) (?:credentials?|token)/i.test(info)) return "auth_failed";
  return "request_failed";
}

async function run(file: string, args: string[], signal: AbortSignal, timeout = 15000) {
  try {
    const { stdout } = await promisify(execFile)(file, args, { windowsHide: true, env: officeEnvironment(), signal, timeout, maxBuffer: 8 * 1024 * 1024, encoding: "utf8" });
    return stdout.trim();
  } catch (error) {
    const { stderr, code } = error as { stderr?: string; code?: string };
    throw new CodeHubError(code === "ENOENT" ? "component" : cliFailure(stderr ?? ""));
  }
}
export type ReadCodeHub = (path: string) => Promise<unknown>;
export function codeHubCli(file: string, site: CodeHubSite, signal: AbortSignal, fixture?: string) {
  const available = codeHubAccess();
  const check = () => {
    signal.throwIfAborted();
    if (!available()) throw new CodeHubError("denied");
  };
  const command = async (args: string[]) => {
    check();
    if (!fixture) return run(file, args, signal);
    const result = await fetch(fixture, { method: "POST", redirect: "error", body: JSON.stringify(args), signal });
    if (!result.ok) throw new CodeHubError(result.status === 503 ? "unavailable" : cliFailure(await result.text()));
    return result.text();
  };
  async function login(username: string) {
    check();
    if (!CODEHUB_USERNAME.test(username) || !isCodeHubSite(site)) throw new CodeHubError("format");
    if (fixture) {
      const response = await fetch(fixture, { method: "POST", redirect: "error", signal,
        body: JSON.stringify(["auth", "login", "--username", username, "-H", "https://" + site]) });
      if (!response.ok) throw new CodeHubError("login_failed");
      return;
    }
    const shell = join(process.env.SystemRoot!, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
    const script = "$p = Start-Process -FilePath $env:AI_BOT_CODEHUB_CLI -ArgumentList 'auth','login','--username',$env:AI_BOT_CODEHUB_USER,'-H',$env:AI_BOT_CODEHUB_HOST -WindowStyle Normal -Wait -PassThru -ErrorAction Stop; exit $p.ExitCode";
    try {
      await promisify(execFile)(shell, ["-NoProfile", "-NonInteractive", "-Command", script], {
        windowsHide: true, signal, env: { ...officeEnvironment(), AI_BOT_CODEHUB_CLI: file, AI_BOT_CODEHUB_USER: username, AI_BOT_CODEHUB_HOST: "https://" + site }
      });
    } catch {
      throw new CodeHubError("login_failed");
    }
  }
  const read: ReadCodeHub = async path => {
    const raw = await command(["api", "GET", "/api/v4/" + path, "-H", "https://" + site, ...(path === "user" ? ["--no-cache"] : [])]);
    check();
    try { return JSON.parse(raw); } catch { throw new CodeHubError("format"); }
  };
  return { read, login, version: async () => {
    const output = await command(["--version"]);
    check();
    try { return cliVersion(output); } catch { throw new CodeHubError("format"); }
  } };
}
