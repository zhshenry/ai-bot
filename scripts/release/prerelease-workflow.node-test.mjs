import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { parse } from "yaml";

const root = fileURLToPath(new URL("../../", import.meta.url));
const workflow = parse(readFileSync(new URL("../../.github/workflows/ai-bot-release-verification.yml", import.meta.url), "utf8"));

test("release verification derives the channel from the exact tag without another manual toggle", () => {
  assert.equal(workflow.on.workflow_dispatch.inputs.prerelease, undefined);
  for (const job of Object.values(workflow.jobs)) assert.equal(job.env.AI_BOT_RELEASE_PRERELEASE, "${{ contains(inputs.tag, '-rc.') }}");
});

test("the real tag validation step accepts RC or stable and rejects other suffixes", { skip: process.platform !== "win32" }, () => {
  const step = workflow.jobs["downloaded-installer"].steps.find(step => step.name === "Validate the exact tag");
  for (const tag of ["v0.3.0-rc.1", "v0.3.0", "v0.3.0-beta.1", "v0.3.0-rc.0", "v00.3.0"]) {
    const result = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", step.run], { encoding: "utf8", env: { ...process.env, AI_BOT_RELEASE_TAG: tag } });
    assert.equal(result.status === 0, tag === "v0.3.0-rc.1" || tag === "v0.3.0", tag);
  }
});

test("all Windows verification steps parse as PowerShell without executing release actions", { skip: process.platform !== "win32" }, () => {
  for (const job of Object.values(workflow.jobs)) for (const step of job.steps.filter(step => step.run)) {
    const result = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", "$tokens=$null; $errors=$null; [void][System.Management.Automation.Language.Parser]::ParseInput($env:AI_BOT_WORKFLOW_STEP,[ref]$tokens,[ref]$errors); if($errors.Count){$errors | ConvertTo-Json -Compress; exit 1}"], {
      encoding: "utf8", env: { ...process.env, AI_BOT_WORKFLOW_STEP: step.run },
    });
    assert.equal(result.status, 0, `${step.name ?? step.run}: ${result.stdout} ${result.stderr}`);
  }
});

test("visible installer acceptance refuses to install outside disposable Windows Actions", { skip: process.platform !== "win32" }, () => {
  const result = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-File", fileURLToPath(new URL("./install-visible.ps1", import.meta.url)), "-Installer", "must-not-run.exe"], {
    encoding: "utf8", env: { ...process.env, GITHUB_ACTIONS: "false", RUNNER_OS: "Windows" },
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /requires a disposable Windows Actions runner/);
});

test("the real PowerShell download step forwards the exact release stage and optional preview flag", { skip: process.platform !== "win32" }, () => {
  const step = workflow.jobs["downloaded-installer"].steps.find(step => step.name === "Download and verify release assets");
  for (const channel of ["draft", "published"]) for (const preview of [false, true]) {
    const result = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", "function node { $global:LASTEXITCODE = 0; ConvertTo-Json -InputObject @($args) -Compress };\n" + step.run], {
      cwd: root, encoding: "utf8", env: { ...process.env, AI_BOT_RELEASE_CHANNEL: channel, AI_BOT_RELEASE_PRERELEASE: String(preview) },
    });
    assert.equal(result.status, 0, result.stderr);
    const args = JSON.parse(result.stdout.trim());
    assert.deepEqual(args, ["scripts/release/publish.mjs", channel === "draft" ? "--verify-draft" : "--verify", "--remote-only", ...(preview ? ["--prerelease"] : [])]);
  }
});
