import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { afterEach, expect, test, vi } from "vitest";
import { peerCheckinDevice, qoderCheckinDevice } from "./peer-checkin-device.ts";
import { PeerCheckinApi } from "./peer-checkin-api.ts";
import { peerCheckinRequest } from "./peer-checkin-http.ts";
import { startFakePeerCheckin } from "../testing/fake-peer-checkin.ts";

const directories: string[] = [];
const children: ChildProcess[] = [];
afterEach(async () => { for (const child of children.splice(0)) if (child.exitCode === null && child.signalCode === null) { const done = once(child, "close"); child.kill(); await done; } for (const directory of directories.splice(0)) { if (!directory.startsWith(join(tmpdir(), "aibot-peer-device-"))) throw new Error("Wrong fixture root"); await rm(directory, { recursive: true, force: true }); } });
function fixture() {
  const profile = mkdtempSync(join(tmpdir(), "aibot-peer-device-")); directories.push(profile);
  const app = join(profile, "installation"), source = { id: "trae-cn-desktop" as const, executable: join(app, "Trae CN.exe"), version: "3.4.33" };
  mkdirSync(join(app, "resources", "app"), { recursive: true }); writeFileSync(join(app, "resources", "app", "product.json"), JSON.stringify({ appVersion: "3.4.33", tronBuildVersion: "2.3.116726" }));
  writeFileSync(join(profile, "machineid"), "fixture-machine-1234567890");
  const latest = join(profile, "logs", "20261215T120000"); mkdirSync(latest, { recursive: true });
  return { profile, source, latest };
}

test("TRAE reuses the initialized registered ID and current product metadata without opening its app", () => {
  const f = fixture(); writeFileSync(join(f.latest, "main.log"), "[ICDRS] (init) initialization done, did: 12345678901234, elapsed: 1\n");
  expect(peerCheckinDevice(f.source, f.profile)).toEqual({ machineId: "fixture-machine-1234567890", registeredId: "12345678901234", pluginVersion: "2.3.116726" });
});

test("TRAE skips empty sessions and uses the newest registration for the current machine", () => {
  const f = fixture();
  for (const [stamp, registration] of [["20261214T120000", ""], ["20261213T120000", "12345678901234"], ["20261212T120000", "98765432101234"]]) {
    const dir = join(f.profile, "logs", stamp); mkdirSync(dir);
    writeFileSync(join(dir, "main.log"), registration ? `[ICDRS] (init) initialization done, did: ${registration}\n` : "");
  }
  expect(peerCheckinDevice(f.source, f.profile)).toEqual({ machineId: "fixture-machine-1234567890", registeredId: "12345678901234", pluginVersion: "2.3.116726" });
  utimesSync(join(f.profile, "machineid"), new Date(), new Date(Date.now() + 5000));
  expect(() => peerCheckinDevice(f.source, f.profile)).toThrow("device");
});

test("TRAE checks the saved device before HTTP access after an empty startup", async () => {
  const f = fixture(), provider = await startFakePeerCheckin(f.source.id);
  try {
    const api = new PeerCheckinApi(f.source.id, () => f.source, {
      device: source => peerCheckinDevice(source, f.profile),
      request: peerCheckinRequest(f.source.id, provider.origin), now: () => provider.state.now,
    });
    const auth = { machineId: provider.state.machine, registeredId: provider.state.device, accessToken: provider.state.access, refreshToken: provider.state.refresh, expiresAt: provider.state.now + 60000 };
    const status = () => api.status(auth, provider.state.account, AbortSignal.timeout(3000));
    expect(() => api.begin(AbortSignal.timeout(3000))).toThrow("device");
    const old = join(f.profile, "logs", "20261214T120000"); mkdirSync(old);
    writeFileSync(join(old, "main.log"), `[ICDRS] (init) initialization done, did: ${auth.registeredId}\n`);
    await expect(status()).resolves.toMatchObject({ value: { status: "ready" } });
    writeFileSync(join(f.latest, "main.log"), "[ICDRS] (init) initialization done, did: 99999999999999\n");
    await expect(status()).rejects.toMatchObject({ problem: "changed" });
    writeFileSync(join(f.latest, "main.log"), "");
    auth.machineId = "other-machine-1234567890";
    await expect(status()).rejects.toMatchObject({ problem: "changed" });
    expect(provider.calls).toHaveLength(1);
    expect(provider.state.claims).toBe(0);
  } finally { await provider.close(); }
});

test.each(["missing", "old", "after-budget"])("TRAE never substitutes a machine ID or skips a nonempty unverified log: %s", mode => {
  const f = fixture();
  if (mode === "old") { const old = join(f.profile, "logs", "20261214T120000"); mkdirSync(old); writeFileSync(join(old, "main.log"), "[ICDRS] (init) initialization done, did: 12345678901234\n"); }
  writeFileSync(join(f.latest, "main.log"), mode === "after-budget" ? `${" ".repeat(256 * 1024)}[ICDRS] (init) initialization done, did: 12345678901234\n` : "No device initialization marker\n");
  expect(() => peerCheckinDevice(f.source, f.profile)).toThrow("device");
});

test("Qoder reads only its own product machine identity and does not manufacture a replacement", () => {
  const f = fixture(), source = { ...f.source, id: "qoder-cn-desktop" as const, version: "0.6.9" };
  expect(() => peerCheckinDevice(source, f.profile)).toThrow("blocked");
  writeFileSync(join(f.profile, "auth.machine-id"), "577475ba-2339-435b-a8da-0575d7ee1444\n");
  expect(peerCheckinDevice(source, f.profile)).toEqual({ machineId: "577475ba-2339-435b-a8da-0575d7ee1444" });
});

test("Qoder consumes the device component's first frame without waiting for the IDE or component exit", async () => {
  const f = fixture(), script = join(f.profile, "device.mjs"), source = { ...f.source, id: "qoder-cn-desktop" as const, version: "0.6.9" };
  writeFileSync(script, 'process.stdin.on("data", raw => { if (JSON.parse(String(raw)).account !== "fixture-owner") process.exit(1); process.stdout.write(JSON.stringify({machineToken:"fixture-token",machineType:"PC",machineCode:"fixture-code"})+"\\n"); }); setInterval(()=>{},1000);');
  const start = vi.fn((_file, args, options) => { expect(args).toEqual(["0", "--account-stdin"]); const child = spawn(process.execPath, [script], { ...options, cwd: f.profile }); children.push(child); return child; });
  expect(await qoderCheckinDevice(source, "fixture-owner", AbortSignal.timeout(3000), start as unknown as typeof spawn)).toEqual({ machineToken: "fixture-token", machineType: "PC", machineCode: "fixture-code" });
  expect(children[0].exitCode).toBeNull(); expect(start).toHaveBeenCalledOnce();
});

test("cancelled device preparation never starts a process", async () => {
  const f = fixture(), signal = AbortSignal.abort(), start = vi.fn();
  await expect(qoderCheckinDevice(f.source, "fixture-owner", signal, start as typeof spawn)).rejects.toThrow(); expect(start).not.toHaveBeenCalled();
});
