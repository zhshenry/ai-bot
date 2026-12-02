import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

const root = join(import.meta.dirname, "../..");
const shell = process.platform === "win32" ? "C:/Program Files/Git/bin/bash.exe" : "/bin/sh";

describe("upstream distribution retirement", () => {
  it.skipIf(!existsSync(shell))("refuses old installers and updaters before running any external command", () => {
    const fixture = mkdtempSync(join(tmpdir(), "ai-bot-retired-distribution-"));
    try {
      for (const file of ["install.sh", "update.sh", "update-npm.sh", "podman/install.sh"]) {
        const child = spawnSync(shell, [join(root, "ops/deploy", file), "--uninstall", "--version", "99.0.0"], {
          cwd: fixture, encoding: "utf8", timeout: 5_000, windowsHide: true,
          env: { PATH: fixture, HOME: fixture, USERPROFILE: fixture, SystemRoot: process.env.SystemRoot },
        });
        expect(child.error).toBeUndefined();
        expect(child.status).toBe(1);
        expect(child.stdout).toBe("");
        expect(child.stderr.trim()).toBe("AI Bot release installation and automatic server updates are not configured. Build this repository locally; no remote installer was run.");
      }
      expect(readdirSync(fixture)).toEqual([]);
    } finally {
      rmSync(fixture, { recursive: true, force: true });
    }
  });

  it("requires a local server image unless an operator explicitly configures another one", () => {
    const compose = parse(readFileSync(join(root, "ops/deploy/docker-compose.yml"), "utf8"));
    expect(compose.services.aibot.image).toBe("${AI_BOT_IMAGE:-ai-bot:local}");
    expect(compose.services.aibot.pull_policy).toBe("never");
    expect(compose.services.aibot.build.context).toBe("../..");
  });

  it("contains no runnable publisher for the retired repositories or npm package", () => {
    for (const file of ["release", "sync-published-release", "prepare-release", "promote-stable", "npm-package", "connector-release", "contributors", "browser-vendor-windows"]) {
      expect(existsSync(join(root, ".github/workflows", `${file}.yml`)), file).toBe(false);
    }
  });
});
