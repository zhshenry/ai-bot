import { spawnSync, execFileSync } from "node:child_process";
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";

import { removeTempDir } from "../server/testing/cleanup.ts";
import { checksFor, pushedCommits } from "./pre-push-check.mjs";

const names = (files: string[]) => checksFor(files).map((check: { name: string }) => check.name);
const guards = (files: string[]) => checksFor(files).find((check: { name: string }) => check.name === "source guards")?.guards ?? [];

describe("what a push's changed files call for", () => {
  it("checks the incoming announcement against the receiving branch and includes new UI subscriptions", () => {
    const before = "b".repeat(40);
    expect(checksFor(["announcements/releases.json"], before)[0].args).toEqual(["scripts/check-announcements.mjs", "--against", before]);
    expect(guards(["src/components/NewCard.tsx"])).toContain("scripts/testing/store-read-ratchet.test.ts");
  });
  it("lints only the changed code", () => {
    const [lint] = checksFor(["server/a.ts", "docs/a.md", "src/b.tsx", "electron/c.mjs"]);
    expect(lint.command).toBe(process.execPath);
    expect(lint.args).toEqual([fileURLToPath(new URL("../node_modules/oxlint/bin/oxlint", import.meta.url)), "--deny-warnings", "server/a.ts", "src/b.tsx", "electron/c.mjs"]);
  });

  it("checks nothing for docs alone", () => {
    expect(names(["README.md", "docs/ci.md"])).toEqual([]);
  });

  it("checks every changed path within Windows command-line limits", () => {
    const files = Array.from({ length: 2_000 }, (_, index) => `server/a directory with spaces/source-${index}.ts`);
    const lint = checksFor(files).filter((check: { name: string }) => check.name === "lint");
    expect(lint.length).toBeGreaterThan(1);
    expect(lint.flatMap((check: { args: string[] }) => check.args.slice(2))).toEqual(files);
    for (const check of lint) expect(check.args.join(" ").length).toBeLessThan(17_000);
  });

  it("checks the catalogs only when one changed", () => {
    expect(names(["src/locales/de.json"])).toContain("locale catalogs");
    expect(names(["server/a.ts"])).not.toContain("locale catalogs");
  });

  it("runs a guard only when a source it reads changed", () => {
    expect(guards(["server/index.ts"])).toEqual(["scripts/testing/file-size-ratchet.test.ts", "src/locales/vocabulary.test.ts"]);
    expect(guards(["scripts/release-ci.mjs"])).toEqual(["scripts/testing/file-size-ratchet.test.ts"]);
    expect(guards(["src/locales/en.json"])).toEqual(["src/locales/vocabulary.test.ts"]);
    expect(guards(["server/a.test.ts", "server/testing/fake.ts"])).toEqual([]);
  });

  it("reads the pushed commits, and a deleted branch sends none", () => {
    const sha = "a".repeat(40);
    expect(pushedCommits(`refs/heads/x ${sha} refs/heads/x ${"0".repeat(40)}\n`)).toEqual([sha]);
    expect(pushedCommits(`(delete) ${"0".repeat(40)} refs/heads/x ${sha}\n`)).toEqual([]);
    expect(pushedCommits("")).toEqual([]);
  });
});

describe("the hook in a checkout without dependencies", () => {
  const dirs: string[] = [];
  afterAll(async () => { for (const dir of dirs) await removeTempDir(dir); });

  function checkout() {
    const dir = mkdtempSync(join(tmpdir(), "aibot-pre-push-hook-"));
    dirs.push(dir);
    const repo = (...args: string[]) => execFileSync("git", args, { cwd: dir, stdio: "ignore" });
    repo("init", "-q");
    repo("-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-q", "--allow-empty", "-m", "start");
    mkdirSync(join(dir, "hooks"));
    const hook = join(dir, "hooks", "pre-push");
    copyFileSync(fileURLToPath(new URL("./git-hooks/pre-push", import.meta.url)), hook);
    chmodSync(hook, 0o755);
    return { dir, hook };
  }

  it.skipIf(process.platform === "win32")("lets the push go and says CI will check it", () => {
    const { dir, hook } = checkout();
    const run = spawnSync(hook, { cwd: dir, encoding: "utf8", input: "", timeout: 10_000 });
    expect(run.status).toBe(0);
    expect(run.stdout).toContain("no dependencies in this checkout");
  });

  it.skipIf(process.platform === "win32")("stays out of the way when skipped", () => {
    const { dir, hook } = checkout();
    writeFileSync(join(dir, "ignored"), "");
    const run = spawnSync(hook, { cwd: dir, encoding: "utf8", input: "", timeout: 10_000, env: { ...process.env, AI_BOT_SKIP_HOOKS: "1" } });
    expect(run.status).toBe(0);
    expect(run.stdout).toContain("skipped");
  });
});

describe("the Node hook with installed tools", () => {
  const dirs: string[] = [];
  afterAll(async () => { for (const dir of dirs) await removeTempDir(dir); });

  function runHook(value: string) {
    const dir = mkdtempSync(join(tmpdir(), "aibot push & tools-"));
    dirs.push(dir);
    const repo = (...args: string[]) => execFileSync("git", args, { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    repo("init", "-q");
    mkdirSync(join(dir, "scripts/testing"), { recursive: true });
    symlinkSync(fileURLToPath(new URL("../node_modules", import.meta.url)), join(dir, "node_modules"), process.platform === "win32" ? "junction" : "dir");
    writeFileSync(join(dir, ".gitignore"), "node_modules/\n");
    writeFileSync(join(dir, "vitest.config.mjs"), 'export default { test: { include: ["scripts/testing/*.test.ts"], maxWorkers: 1 } };\n');
    writeFileSync(join(dir, "scripts/testing/file-size-ratchet.test.ts"), `import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
it("guards the pushed source", () => expect(readFileSync("scripts/check & case.mjs", "utf8"), "scripts/check & case.mjs").not.toContain('"bad"'));
`);
    repo("add", ".");
    repo("-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-q", "-m", "base");
    repo("update-ref", "refs/remotes/origin/main", "HEAD");
    writeFileSync(join(dir, "scripts/check & case.mjs"), `export const value = ${JSON.stringify(value)};\n`);
    repo("add", ".");
    repo("-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-q", "-m", "change");
    const sha = repo("rev-parse", "HEAD").trim();
    return spawnSync(process.execPath, [fileURLToPath(new URL("./pre-push-check.mjs", import.meta.url))], {
      cwd: dir, encoding: "utf8", timeout: 30_000,
      input: `refs/heads/test ${sha} refs/heads/test ${"0".repeat(40)}\n`,
      env: { ...process.env, HOME: dir, USERPROFILE: dir },
    });
  }

  it("runs lint and source guards without a shell, including paths with spaces and ampersands", () => {
    const run = runHook("good");
    expect(run.error).toBeUndefined();
    expect(run.status, run.stdout + run.stderr).toBe(0);
    expect(run.stdout + run.stderr).not.toMatch(/ENOENT|did not start|did not settle|did not finish/);
  }, 30_000);

  it("blocks a real source-guard failure", () => {
    const run = runHook("bad");
    expect(run.error).toBeUndefined();
    expect(run.status, run.stdout + run.stderr).toBe(1);
    expect(run.stderr).toContain("source guards failed");
  }, 30_000);
});
