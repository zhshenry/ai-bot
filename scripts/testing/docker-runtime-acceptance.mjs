import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve, join } from "node:path";

const image = process.argv[2];
assert.ok(image, "Pass the image built from this candidate");
const engine = process.argv[3] ?? "docker";
assert.ok(["docker", "podman"].includes(engine));
const output = resolve(".aibot-scratch/verify-evidence/rel005-platform"); mkdirSync(output, { recursive: true });
const name = `aibot-rel005-${process.pid}-${Date.now()}`;
const report = { sha: process.env.GITHUB_SHA ?? null, engine, image, scope: "Owned ephemeral container, loopback health and persistent data", checks: [] };
let owned = false;
const docker = (args, optional = false) => {
  const result = spawnSync(engine, args, { encoding: "utf8", timeout: 120000 });
  if (!optional) assert.equal(result.status, 0, result.stderr || result.stdout || String(result.error));
  return result;
};
const ready = async () => {
  const end = Date.now() + 90000;
  while (Date.now() < end) {
    const result = docker(["exec", name, "node", "-e", "fetch('http://127.0.0.1:8799/api/health').then(async r=>{if(!r.ok||!(await r.text()).includes('ai-bot'))process.exit(1)}).catch(()=>process.exit(1))"], true);
    if (result.status === 0) return;
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
  throw new Error("Container health did not become ready");
};
try {
  docker(["run", "--detach", "--name", name, "--label", "ai-bot.verification=rel005", "--env", "AI_BOT_DISABLE_MODEL_MANIFEST_FETCH=1", "--env", "AI_BOT_DISABLE_ANNOUNCEMENTS=1", image]); owned = true;
  await ready();
  const uid = docker(["exec", name, "id", "-u"]).stdout.trim(); assert.notEqual(uid, "0");
  report.checks.push("Built candidate starts with a non-root server and responds inside its loopback namespace");
  docker(["exec", name, "node", "-e", "require('node:fs').writeFileSync('/data/rel005-persistence.txt','Synthetic container restart fixture')"]);
  docker(["restart", name]); await ready();
  assert.equal(docker(["exec", name, "cat", "/data/rel005-persistence.txt"]).stdout, "Synthetic container restart fixture");
  report.checks.push("Restart keeps fixture data in the image's data volume");
  report.status = "passed";
} catch (error) {
  report.status = "failed"; report.error = String(error); process.exitCode = 1;
  if (owned) {
    const logs = docker(["logs", "--tail", "100", name], true);
    writeFileSync(join(output, `${engine}-container.log`), `${logs.stdout ?? ""}${logs.stderr ?? ""}`);
  }
} finally {
  if (owned) docker(["rm", "--force", "--volumes", name], true);
  writeFileSync(join(output, `${engine}-container.json`), JSON.stringify(report, null, 2)); console.log(JSON.stringify(report));
}
