import { spawnSync } from "node:child_process";
import { mkdirSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { fileFixtureEnv, fileFixtureRoot } from "./file-fixture.ts";
import { shortFixturePath } from "./short-fixture-path.ts";

const roots: string[] = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });
const fixture = () => { const root = fileFixtureRoot("aibot-file-fixture-"); roots.push(root); return root; };

it("canonicalizes a Windows short home and overrides inherited data directories in the child", () => {
  const home = fixture(), data = join(home, "data");
  mkdirSync(data);
  const alias = shortFixturePath(home);
  const environment = fileFixtureEnv(alias, join(alias, "data"));
  expect(environment.HOME).toBe(realpathSync.native(home));
  const child = spawnSync(process.execPath, ["-e", "console.log(JSON.stringify(Object.fromEntries(['HOME','USERPROFILE','AI_BOT_DATA_DIR','AI_BOT_PROTECTED_DATA_DIR'].map(key=>[key,process.env[key]]))))"], {
    encoding: "utf8", env: { ...process.env, AI_BOT_DATA_DIR: join(home, "inherited"), AI_BOT_PROTECTED_DATA_DIR: join(home, "inherited"), ...environment },
  });
  expect(child.status, child.stderr).toBe(0);
  expect(JSON.parse(child.stdout)).toEqual({ HOME: home, USERPROFILE: home, AI_BOT_DATA_DIR: data, AI_BOT_PROTECTED_DATA_DIR: data });
});

it("rejects an external data directory, including one reached through an owned junction", () => {
  const home = fixture(), outside = fixture();
  expect(() => fileFixtureEnv(home, outside)).toThrow(/inside its own home/);
  const linked = join(home, "data");
  symlinkSync(outside, linked, process.platform === "win32" ? "junction" : "dir");
  expect(() => fileFixtureEnv(home, linked)).toThrow(/inside its own home/);
  expect(() => fileFixtureEnv(home, home)).toThrow(/inside its own home/);
});
