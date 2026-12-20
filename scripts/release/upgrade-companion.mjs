import assert from "node:assert/strict";
import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { launchWorkBuddyPipe } from "../../server/desktop-apps/workbuddy-bridge.ts";
import { until } from "./desktop-verification.mjs";

export async function launchUpgradeCompanion(installDirectory) {
  const marker = join(dirname(installDirectory), "companion.json");
  const stop = marker + ".stop";
  const previous = process.cwd();
  const program = `
    const fs = require("node:fs");
    const marker = process.argv[1];
    fs.writeFileSync(marker, JSON.stringify({ cwd: process.cwd(), pid: process.pid }), { flag: "wx" });
    setInterval(() => { if (fs.existsSync(marker + ".stop")) process.exit(0); }, 100);
    setTimeout(() => process.exit(1), 10 * 60_000);
  `;
  let child;
  try {
    process.chdir(installDirectory);
    child = launchWorkBuddyPipe(process.execPath, ["-e", program, marker]);
  } finally { process.chdir(previous); }
  const close = async () => {
    writeFileSync(stop, "");
    await until(() => child.exitCode !== null || child.signalCode !== null, 15_000, "external app exit");
  };
  try {
    await until(() => existsSync(marker) && readFileSync(marker, "utf8").endsWith("}"), 15_000, "external app startup");
    const { cwd, pid } = JSON.parse(readFileSync(marker, "utf8"));
    assert.equal(realpathSync.native(cwd), realpathSync.native(dirname(process.execPath)));
    return { close, verify() {
      assert.equal(child.exitCode, null);
      assert.equal(child.signalCode, null);
      process.kill(pid, 0);
    } };
  } catch (error) { await close(); throw error; }
}
