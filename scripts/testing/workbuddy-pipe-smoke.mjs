import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";

export async function smokeWorkBuddyPipe(worker, home) {
  const app = join(home, "workbuddy-pipe-app.mjs"), heartbeat = join(home, "workbuddy-pipe-heartbeat"), quit = join(home, "workbuddy-pipe-quit");
  writeFileSync(app, `import {Socket} from 'node:net';import {writeFileSync,existsSync} from 'node:fs';const input=new Socket({fd:3,readable:true,writable:false}),output=new Socket({fd:4,readable:false,writable:true});let ticks=0;writeFileSync(${JSON.stringify(heartbeat)},'0');setInterval(()=>{if(existsSync(${JSON.stringify(quit)}))process.exit(0);writeFileSync(${JSON.stringify(heartbeat)},String(++ticks));},25);input.on('data',chunk=>output.write(chunk));`);
  const child = spawn(process.execPath, [worker, JSON.stringify({ executable: process.execPath, args: [app] })], { env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" }, windowsHide: true, stdio: ["ignore", "ignore", "pipe", "pipe", "pipe"] });
  let stderr = ""; child.stderr.on("data", chunk => { stderr += chunk; });
  const closed = once(child, "close"), exit = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Packaged WorkBuddy pipe did not close: " + stderr)), 10_000);
    closed.then(value => { clearTimeout(timer); resolve(value); }, error => { clearTimeout(timer); reject(error); });
  });
  try {
    const frame = Buffer.from('{"id":1,"method":"fixture.echo"}\0');
    const echoed = once(child.stdio[4], "data", { signal: AbortSignal.timeout(5000) }); child.stdio[3].write(frame);
    assert.deepEqual((await echoed)[0], frame);
    const before = Number(readFileSync(heartbeat, "utf8"));
    child.stdio[3].end(); child.stdio[4].destroy();
    const deadline = Date.now() + 5000;
    while (Number(readFileSync(heartbeat, "utf8")) <= before + 2) { assert(Date.now() < deadline, "Desktop stopped when control detached"); await delay(25); }
    assert.equal(child.exitCode, null);
    writeFileSync(quit, "quit"); assert.equal((await exit)[0], 0);
    return { forwarded: true, desktopSurvivedDetach: true, workerExitedWithDesktop: true };
  } finally {
    writeFileSync(quit, "quit");
    await exit.catch(() => { child.kill(); });
  }
}
