import { spawnSync } from "node:child_process";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import type { Message, Store } from "../store.ts";
import { gitEnvironment } from "./working-copy-state.ts";
import { attachGitReceipt, gitOperationReceipt } from "./operation-receipt.ts";
import { pageMessage } from "../host/message-pages.ts";

const root = realpathSync.native(mkdtempSync(join(tmpdir(), "ai-bot-receipt-")));
const local = join(root, "a"), peer = join(root, "b"), origin = join(root, "remote.git");
const github = "https://github.com/example/alpha.git";
const codehub = "git@codehub-g.huawei.com:team/project/alpha.git";
const git = (cwd: string, ...args: string[]) => {
  const result = spawnSync("git", ["-c", "protocol.allow=never", "-c", "protocol.file.allow=always",
    "-c", "user.email=bot@example.invalid", "-c", "user.name=Bot", "-c", "core.autocrlf=false", ...args],
  { cwd, env: gitEnvironment(cwd), encoding: "utf8", windowsHide: true });
  const output = result.stderr + result.stdout;
  if (result.status !== 0 && !output.includes("CONFLICT")) throw new Error(output);
  return output;
};
function commit(dir: string, line: string) {
  writeFileSync(join(dir, "测试.ts"), line + "\n");
  git(dir, "add", ".");
  git(dir, "commit", "-m", line);
}
function report(output: string, url: string) {
  return output.replace(/^(From|To) .+$/m, "$1 " + url);
}
const tool = (command: string, output: string, ok = true) => ({ name: "Bash", input: JSON.stringify({ command }), output, ok });
let pulled: string, pushed: string, conflict: string;
beforeAll(() => {
  git(root, "init", "--bare", "-b", "dev", origin);
  git(root, "clone", origin, local);
  commit(local, "base");
  git(local, "push", "-u", "origin", "dev");
  git(root, "clone", origin, peer);
  commit(peer, "other");
  git(peer, "push");
  pulled = git(local, "pull", "--ff-only", "origin", "dev");
  git(local, "remote", "set-url", "origin", github);
}, 30000);
afterAll(() => rmSync(root, { force: true, recursive: true }));

it("verifies a real fast forward and persists its summary when the tool preview is clipped", async () => {
  const output = report(pulled, github);
  const receipt = await gitOperationReceipt(local, tool("git pull --ff-only origin dev", JSON.stringify([{ type: "text", text: output }])));
  expect(receipt).toMatchObject({ platform: "GitHub", repo: "example/alpha", kind: "pull", from: "origin/dev", to: "dev",
    commitCount: 1, commits: [{ title: "other" }], fileCount: 1, files: [{ path: "测试.ts", added: 1, removed: 1 }] });
  const page = pageMessage({ id: "m", at: 1, role: "bot", kind: "activity", tool: { name: "Bash", gitReceipt: receipt, output: "x".repeat(3100) } });
  expect(page.tool).toMatchObject({ clipped: true, gitReceipt: receipt });
});

it("patches the original activity only while the tool and pinned folder still match", async () => {
  const step: Message = { id: "m", role: "bot", kind: "activity", at: 1, tool: tool("git pull", report(pulled, github)) };
  const patchMessage = vi.fn();
  let cwd = local;
  const store = { taskByThread: () => ({ cwd }), messagesFor: () => [step], patchMessage } as unknown as Pick<Store, "taskByThread" | "messagesFor" | "patchMessage">;
  const pending = attachGitReceipt(store, "bot", "thread", step);
  cwd = peer;
  await pending;
  expect(patchMessage).not.toHaveBeenCalled();
  cwd = local;
  await attachGitReceipt(store, "bot", "thread", { ...step, tool: { ...step.tool! } });
  expect(patchMessage).not.toHaveBeenCalled();
  await attachGitReceipt(store, "bot", "thread", step);
  expect(patchMessage).toHaveBeenCalledWith("thread", "m", { tool: expect.objectContaining({ gitReceipt: expect.objectContaining({ kind: "pull" }) }) });
}, 18000);

it("omits unrelated, forged, stale, unsupported, compound, and unchanged results", async () => {
  const output = report(pulled, github);
  for (const step of [tool("git pull", "Already up to date."), tool("git push", "Everything up-to-date"),
    tool("git pull", output, false), tool("git pull", output.replace("Updating ", "Updating deadbeef")),
    tool("git pull", report(output, codehub)), tool("git pull", output.replace("github.com", "github.com.invalid")),
    tool("git pull && git status", output), tool("git status", output), tool("git pull", JSON.stringify({ exitCode: 1, output })),
    { ...tool("git pull", output), name: "get_profile" },
    { ...tool("git pull", output), input: JSON.stringify({ command: "git pull", cwd: peer }) },
    tool("git pull", "CONFLICT (content): Merge conflict in x", false)]) {
    expect(await gitOperationReceipt(local, step)).toBeUndefined();
  }
});

it("reads a confirmed push from a Codex command, excluding secrets and rejected pushes", async () => {
  git(local, "remote", "set-url", "origin", origin);
  commit(local, "first");
  writeFileSync(join(local, "data.bin"), Buffer.from([0, 255]));
  commit(local, "second");
  pushed = git(local, "push", "origin", "dev");
  git(local, "remote", "set-url", "origin", github);
  const output = report(pushed, "https://user:private@github.com/example/alpha.git");
  const command = "git push origin dev";
  const receipt = await gitOperationReceipt(local, { ...tool(command, JSON.stringify({ output, exitCode: 0 })), name: command });
  expect(receipt).toMatchObject({ kind: "push", from: "dev", to: "origin/dev", commitCount: 2, fileCount: 2,
    files: [{ path: "data.bin", added: null, removed: null }, { path: "测试.ts", added: 1, removed: 1 }] });
  expect(JSON.stringify(receipt)).not.toContain("private");
  expect(await gitOperationReceipt(local, tool(command, output, false))).toBeUndefined();
  expect(await gitOperationReceipt(local, tool("git pull", report(pulled, github)))).toBeUndefined();
}, 15000);

it("recognizes a merge pull by its two exact parents", async () => {
  git(local, "remote", "set-url", "origin", origin);
  git(peer, "pull", "--ff-only");
  commit(peer, "remote file change");
  git(peer, "push");
  writeFileSync(join(local, "local.txt"), "local");
  git(local, "add", "local.txt");
  git(local, "commit", "-m", "local only");
  const merge = git(local, "pull", "--no-rebase", "origin", "dev");
  git(local, "remote", "set-url", "origin", codehub);
  const result = await gitOperationReceipt(local, tool("git pull --no-rebase origin dev", report(merge, codehub)));
  expect(result).toMatchObject({ kind: "pull", platform: "CodeHub", fileCount: 1, files: [{ path: "测试.ts" }] });
  git(local, "remote", "set-url", "origin", origin);
  git(local, "push");
}, 15000);

it("requires unmerged index entries for a CodeHub conflict and never resolves it", async () => {
  git(local, "remote", "set-url", "origin", origin);
  git(peer, "pull", "--ff-only");
  commit(peer, "remote change");
  commit(local, "local change");
  git(peer, "push");
  conflict = git(local, "pull", "--no-rebase", "origin", "dev");
  git(local, "remote", "set-url", "origin", codehub);
  const before = git(local, "ls-files", "-u");
  const receipt = await gitOperationReceipt(local, tool("git pull --no-rebase origin dev", report(conflict, codehub), false));
  expect(receipt).toMatchObject({ kind: "conflict", platform: "CodeHub", repo: "team/project/alpha", paths: ["测试.ts"], fileCount: 1 });
  expect(git(local, "ls-files", "-u")).toBe(before);
}, 15000);
