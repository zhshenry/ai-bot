import { spawn } from "node:child_process";
import { closeSync, openSync, readFileSync, readSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { z } from "zod";
import type { PeerSource } from "./peer-protocol.ts";
import { WorkBuddyError } from "./workbuddy-api.ts";

export interface PeerCheckinDevice {
  machineId: string;
  registeredId?: string;
  pluginVersion?: string;
  native?: { machineToken: string; machineType: string; machineCode: string };
}

export function peerCheckinDevice(source: PeerSource, profile = join(process.env.APPDATA ?? "", source.id === "trae-cn-desktop" ? "Trae CN" : "com.qodercn.app.stable")): PeerCheckinDevice {
  try {
    // Qoder CN 0.6.9 persists the browser authorization identity separately from its native device sample.
    const machineId = readFileSync(join(profile, source.id === "trae-cn-desktop" ? "machineid" : "auth.machine-id"), "utf8").trim();
    if (!/^[\w-]{16,128}$/.test(machineId)) throw new Error("Missing machine identity");
    if (source.id !== "trae-cn-desktop") { if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(machineId)) throw new Error("Invalid machine identity"); return { machineId }; }
    const logs = join(profile, "logs");
    const latest = readdirSync(logs, { withFileTypes: true }).filter(entry => entry.isDirectory() && /^\d{8}T\d{6}$/.test(entry.name)).map(entry => entry.name).sort().at(-1);
    if (!latest) throw new Error("Missing device registration");
    const file = openSync(join(logs, latest, "main.log"), "r");
    try {
      const head = Buffer.alloc(256 * 1024), length = readSync(file, head, 0, head.length, 0);
      const registeredId = /\[ICDRS\] \(init\) initialization done, did: ([0-9]{10,30})(?=,|\s|$)/.exec(head.toString("utf8", 0, length))?.[1];
      if (!registeredId) throw new Error("Missing device registration");
      const product = JSON.parse(readFileSync(join(dirname(source.executable), "resources", "app", "product.json"), "utf8"));
      if (product.appVersion !== source.version || product.tronBuildVersion !== undefined && typeof product.tronBuildVersion !== "string") throw new Error("Product metadata changed");
      return { machineId, registeredId, pluginVersion: product.tronBuildVersion || "local" };
    } finally { closeSync(file); }
  } catch { throw new WorkBuddyError("blocked"); }
}

export async function qoderCheckinDevice(source: PeerSource, account: string, signal: AbortSignal, start: typeof spawn = spawn): Promise<NonNullable<PeerCheckinDevice["native"]>> {
  const executable = join(dirname(source.executable), "resources", "umid", "runtime-info.exe");
  signal.throwIfAborted();
  try {
    // Qoder CN 0.6.9 consumes the first JSON line and lets its device component finish independently.
    return await new Promise((resolve, reject) => {
      const child = start(executable, ["0", "--account-stdin"], { cwd: dirname(executable), windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
      let output = "", errors = 0, settled = false;
      const cleanup = () => { clearTimeout(timer); signal.removeEventListener("abort", fail); };
      const fail = () => { if (settled) return; settled = true; cleanup(); child.kill(); reject(new WorkBuddyError("blocked")); };
      const finish = (line: string) => {
        if (settled) return;
        try {
          const field = z.string().trim().min(1).max(4096).regex(/^[\x21-\x7e](?:[\x20-\x7e]*[\x21-\x7e])?$/);
          const value = z.object({ machineToken: field, machineType: field, machineCode: field }).parse(JSON.parse(line));
          settled = true; cleanup(); child.stdout?.destroy(); child.stderr?.destroy(); child.unref(); resolve(value);
        } catch { fail(); }
      };
      const timer = setTimeout(fail, 25_000); timer.unref();
      child.on("error", fail); child.once("close", code => { if (!settled) { if (code === 0 && output.trim()) finish(output); else fail(); } });
      child.stdout?.on("data", chunk => { output += chunk.toString("utf8"); if (Buffer.byteLength(output) > 32 * 1024) { fail(); return; } const end = output.indexOf("\n"); if (end >= 0) finish(output.slice(0, end)); });
      child.stderr?.on("data", chunk => { errors += chunk.byteLength; if (errors > 32 * 1024) fail(); });
      signal.addEventListener("abort", fail, { once: true }); if (signal.aborted) { fail(); return; }
      child.stdin?.on("error", fail); child.stdin?.end(`${JSON.stringify({ account })}\n`);
    });
  } catch (error) { signal.throwIfAborted(); if (error instanceof WorkBuddyError) throw error; throw new WorkBuddyError("blocked"); }
}
