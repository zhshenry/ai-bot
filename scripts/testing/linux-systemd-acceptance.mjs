import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

assert.equal(process.platform, "linux");
const output = resolve(".aibot-scratch/verify-evidence/rel005-platform");
mkdirSync(output, { recursive: true });
const home = mkdtempSync(join(tmpdir(), "aibot-systemd-acceptance-")), data = join(home, "data");
mkdirSync(data);
const report = { sha: process.env.GITHUB_SHA ?? null, scope: "Disposable runner; current CLI, synthetic legacy unit and configuration upgrade", checks: [] };
const installed = [];
const unitFile = name => `/etc/systemd/system/${name}.service`;
const run = (command, args, optional = false) => {
  const result = spawnSync(command, args, { encoding: "utf8", timeout: 120000, env: { ...process.env, HOME: home, AI_BOT_DISABLE_MODEL_MANIFEST_FETCH: "1", AI_BOT_DISABLE_ANNOUNCEMENTS: "1" } });
  if (!optional) assert.equal(result.status, 0, `${command}: ${result.stderr || result.stdout || result.error}`);
  return result;
};
const service = (...args) => run("sudo", ["systemctl", ...args]);
const port = async () => {
  const listener = createServer();
  await new Promise(resolve => listener.listen(0, "127.0.0.1", resolve));
  const value = listener.address().port;
  await new Promise(resolve => listener.close(resolve));
  return value;
};
const ready = async number => {
  const end = Date.now() + 60000;
  while (Date.now() < end) {
    try {
      const response = await fetch(`http://127.0.0.1:${number}/api/config`, { signal: AbortSignal.timeout(2000) });
      if (response.ok && (await response.json()).everyBotRules === "Systemd persistence fixture") return;
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
  throw new Error("The installed service did not preserve its fixture configuration");
};
const generate = number => {
  run(process.execPath, ["--experimental-strip-types", resolve("server/ai-bot.ts"), "service", "install", "--port", String(number), "--data-dir", data]);
  const generated = join(data, "ai-bot.service");
  const text = readFileSync(generated, "utf8");
  assert.ok(text.includes(data) && text.includes("Restart=always"));
  assert.ok(!text.includes("npm install") && !text.includes("npx"));
  writeFileSync(generated, text.replace("[Service]\n", "[Service]\nEnvironment=AI_BOT_DISABLE_MODEL_MANIFEST_FETCH=1\nEnvironment=AI_BOT_DISABLE_ANNOUNCEMENTS=1\n"));
  return generated;
};
try {
  for (const name of ["ai-bot", "ai-bot-legacy-fixture"]) assert.equal(existsSync(unitFile(name)), false, "Refuse an existing service");
  writeFileSync(join(data, "config.json"), JSON.stringify({ everyBotRules: "Systemd persistence fixture", features: { smartSetupChoices: false } }));
  const first = await port(), generated = generate(first);
  run("sudo", ["install", "-m", "644", generated, unitFile("ai-bot-legacy-fixture")]); installed.push("ai-bot-legacy-fixture");
  service("daemon-reload"); service("start", "ai-bot-legacy-fixture"); await ready(first);
  service("stop", "ai-bot-legacy-fixture");
  run("sudo", ["install", "-m", "644", generated, unitFile("ai-bot")]); installed.push("ai-bot");
  service("daemon-reload"); service("enable", "--now", "ai-bot"); await ready(first);
  report.checks.push("Synthetic previous service stopped; new service starts with the same persisted workspace");
  const before = service("show", "ai-bot", "--property=MainPID", "--value").stdout.trim();
  service("restart", "ai-bot"); await ready(first);
  const after = service("show", "ai-bot", "--property=MainPID", "--value").stdout.trim();
  assert.notEqual(before, after); assert.notEqual(after, "0");
  report.checks.push("Real systemd restart replaces the process and preserves application settings");
  const second = await port(); generate(second);
  run("sudo", ["install", "-m", "644", generated, unitFile("ai-bot")]);
  service("daemon-reload"); service("restart", "ai-bot"); await ready(second);
  report.checks.push("CLI-generated configuration upgrade takes effect after reload and restart");
  const killed = service("show", "ai-bot", "--property=MainPID", "--value").stdout.trim();
  service("kill", "--signal=SIGKILL", "--kill-whom=main", "ai-bot");
  const recoveryDeadline = Date.now() + 60000;
  let recovered = "0";
  while (Date.now() < recoveryDeadline) {
    recovered = service("show", "ai-bot", "--property=MainPID", "--value").stdout.trim();
    if (recovered !== "0" && recovered !== killed) break;
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
  assert.notEqual(recovered, "0"); assert.notEqual(recovered, killed);
  await ready(second);
  report.checks.push("Restart=always restores the killed service with its persisted workspace");
  report.status = "passed";
} catch (error) {
  report.status = "failed"; report.error = String(error); process.exitCode = 1;
  const journal = run("sudo", ["journalctl", "-u", "ai-bot", "-u", "ai-bot-legacy-fixture", "--no-pager", "-n", "100"], true);
  writeFileSync(join(output, "systemd.log"), `${journal.stdout ?? ""}${journal.stderr ?? ""}`);
} finally {
  for (const name of installed.reverse()) {
    run("sudo", ["systemctl", "disable", "--now", name], true);
    run("sudo", ["rm", "--", unitFile(name)], true);
  }
  if (installed.length) run("sudo", ["systemctl", "daemon-reload"], true);
  writeFileSync(join(output, "systemd.json"), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
}
