import { execFile } from "node:child_process";
import { lstat, realpath } from "node:fs/promises";
import { isAbsolute, join, resolve } from "node:path";
import { promisify } from "node:util";
import type { GitReceipt } from "../../shared/git-receipt.ts";
import type { WireTool } from "../../shared/wire-tool.ts";
import type { Message, Store } from "../store.ts";
import { githubRepoOf } from "../github/git-repos.ts";
import { redactSecretsInText } from "../redact.ts";
import { gitEnvironment, samePath } from "./working-copy-state.ts";

const execute = promisify(execFile);
const LIMIT = 20;
const clean = (value: string) => redactSecretsInText(value).replace(/[\p{Cc}\p{Cf}]/gu, " ").slice(0, 180);

function repository(url: string) {
  const github = githubRepoOf(url);
  if (github) return { platform: "GitHub" as const, repo: github, site: "github.com" };
  const match = /^(?:https:\/\/|git@|ssh:\/\/git@)(codehub-g|open\.codehub)\.huawei\.com(?::\d+)?[/:]([\w.-]+(?:\/[\w.-]+)+?)(?:\.git)?\/?$/i.exec(url);
  if (match && match[2]!.length <= 180) return { platform: "CodeHub" as const, repo: match[2]!.replace(/\.git$/i, ""), site: match[1]!.toLowerCase() };
}

function outputOf(output: string, ok: boolean) {
  if (!/^\s*[[{]/.test(output)) return output;
  const value = JSON.parse(output);
  if (typeof value.exitCode === "number" && (value.exitCode === 0) !== ok) return "";
  if (typeof value.output === "string") return value.output;
  const parts = Array.isArray(value) ? value : value.content;
  return Array.isArray(parts) ? parts.map(part => part?.type === "text" ? part.text : "").join("\n") : "";
}

export async function attachGitReceipt(store: Pick<Store, "taskByThread" | "messagesFor" | "patchMessage">, botId: string, threadId: string, step: Message) {
  const tool = step.tool;
  const folder = store.taskByThread(botId, threadId)?.cwd;
  if (!tool || tool.gitReceipt || !folder) return;
  const gitReceipt = await gitOperationReceipt(folder, tool);
  if (!gitReceipt || store.taskByThread(botId, threadId)?.cwd !== folder) return;
  const current = store.messagesFor(threadId).find(row => row.id === step.id);
  if (current?.tool === tool) store.patchMessage(threadId, step.id, { tool: { ...tool, gitReceipt } });
}

export async function gitOperationReceipt(folder: string, tool: WireTool): Promise<GitReceipt | undefined> {
  if (!tool.input || !tool.output || tool.ok === undefined || !/\bgit(?:\.exe)?\s/i.test(tool.input)) return;
  try {
    const input = JSON.parse(tool.input);
    if (typeof input.command !== "string" || (input.cwd && !samePath(input.cwd, folder))) return;
    if (!/^(?:bash|powershell|shell|exec_command|shell_command)$/i.test(tool.name) && tool.name !== input.command) return;
    const command = input.command.trim().replace(/^(?:.*[\\/])?(?:pwsh|powershell)(?:\.exe)? -Command ["'](git [^'"]+)["']$/i, "$1")
      .replace(/^(?:\/bin\/)?(?:ba)?sh -lc '([^']+)'$/, "$1");
    const match = /^git(?:\.exe)?\s+(pull|push)(?:\s+(?:--ff-only|--no-rebase|--rebase|-u|--set-upstream))*?(?:\s+([a-zA-Z0-9_][\w.-]*)(?:\s+([a-zA-Z0-9_][\w./-]*))?)?$/.exec(command);
    if (!match || !isAbsolute(folder)) return;
    const push = match[1] === "push";
    const output = outputOf(tool.output, tool.ok).replaceAll(String.fromCharCode(27) + "[0m", "").replace(/\r/g, "");
    const conflict = !push && !tool.ok && /^CONFLICT \(/m.test(output);
    if (!tool.ok && !conflict) return;
    const target = (push ? /^To (\S+)$/m : /^From (\S+)$/m).exec(output);
    const source = target && repository(target[1]!);
    if (!source || (output.match(/^(?:To|From) /gm)?.length ?? 0) !== 1) return;
    const range = (push ? /^\s+([a-f0-9]{7,64})\.\.([a-f0-9]{7,64})\s+(\S+) -> (\S+)$/m :
      /^Updating ([a-f0-9]{7,64})\.\.([a-f0-9]{7,64})\nFast-forward$/m).exec(output);
    const merge = !push && tool.ok && /^Merge made by the .+ strategy\.$/m.test(output);
    if (!conflict && !range && !merge) return;

    // Only inspect the pinned local checkout, never a path, program or transport supplied by a tool.
    if (!samePath(await realpath(folder), resolve(folder)) || !(await lstat(join(folder, ".git"))).isDirectory()) return;
    const env = gitEnvironment(folder);
    const deadline = Date.now() + 5000;
    const git = async (...args: string[]) => {
      const timeout = deadline - Date.now();
      if (timeout <= 0) throw new Error("Git receipt timeout");
      const { stdout } = await execute("git", ["--no-pager", "--no-optional-locks", "-C", folder,
        "-c", "protocol.allow=never", "-c", "core.fsmonitor=false", "-c", "core.hooksPath=/dev/null",
        "-c", "log.showSignature=false", "-c", "diff.submodule=short", ...args],
      { env, timeout, windowsHide: true, maxBuffer: 512 * 1024 });
      return stdout.trimEnd();
    };
    const branch = await git("symbolic-ref", "--short", "HEAD");
    if (!/^[\w][\w./-]{0,150}$/.test(branch)) return;
    const remote = match[2] ?? await git("config", "--get", "branch." + branch + ".remote");
    if (!/^[\w][\w.-]{0,63}$/.test(remote)) return;
    const actual = repository(await git("remote", "get-url", ...(push ? ["--push"] : []), "--all", remote));
    if (!actual || actual.platform !== source.platform || actual.repo !== source.repo || actual.site !== source.site) return;
    const upstream = push ? range?.[4] : match[3] ?? (await git("config", "--get", "branch." + branch + ".merge")).replace(/^refs\/heads\//, "");
    if (!upstream || !/^[\w][\w./-]{0,150}$/.test(upstream)) return;
    if (push && (range?.[3] !== branch && range?.[3] !== "HEAD" || match[3] && match[3] !== range?.[3])) return;
    const tracking = remote + "/" + upstream;
    const base = { platform: source.platform, repo: clean(source.repo), from: clean(push ? branch : tracking), to: clean(push ? tracking : branch) };
    const trackingId = await git("rev-parse", "--verify", "refs/remotes/" + tracking);
    if (conflict) {
      if (await git("rev-parse", "--verify", "MERGE_HEAD") !== trackingId) return;
      const unmerged = await git("ls-files", "--unmerged", "-z");
      const files = [...new Set(unmerged.split("\0").filter(Boolean).map(row => row.slice(row.indexOf("\t") + 1)))];
      if (files.length) return { ...base, kind: "conflict", paths: files.slice(0, LIMIT).map(clean), fileCount: files.length };
      return;
    }
    const [before, after] = await Promise.all([
      git("rev-parse", "--verify", push ? range![1] + "^{commit}" : "ORIG_HEAD"),
      git("rev-parse", "--verify", "HEAD"),
    ]);
    if (before === after) return;
    if (merge) {
      if (await git("rev-list", "--parents", "-n", "1", after) !== [after, before, trackingId].join(" ")) return;
    } else if (!range || after !== trackingId || !before.startsWith(range[1]!) || !after.startsWith(range[2]!)) return;
    const span = before + ".." + after;
    const [count, log, stats] = await Promise.all([
      git("rev-list", "--count", span),
      git("log", "--no-show-signature", "--no-notes", "--no-decorate", "-n", String(LIMIT), "--format=%H%x09%s", span),
      git("diff", "--no-ext-diff", "--no-textconv", "--no-renames", "--numstat", "-z", before, after, "--"),
    ]);
    const commits = log.split("\n").map(row => ({ id: row.slice(0, 7), title: clean(row.slice(row.indexOf("\t") + 1)) }));
    const files = stats.split("\0").filter(Boolean).map(row => {
      const [plus, minus, ...path] = row.split("\t");
      return { path: clean(path.join("\t")), added: plus === "-" ? null : Number(plus), removed: minus === "-" ? null : Number(minus) };
    });
    if (!Number.isSafeInteger(Number(count)) || Number(count) < commits.length || !log.startsWith(after + "\t")) return;
    return { ...base, kind: push ? "push" : "pull", before: before.slice(0, 7), after: after.slice(0, 7),
      commits, commitCount: Number(count), files: files.slice(0, LIMIT), fileCount: files.length,
      added: files.reduce((n, f) => n + (f.added ?? 0), 0), removed: files.reduce((n, f) => n + (f.removed ?? 0), 0) };
  } catch { return undefined; }
}
