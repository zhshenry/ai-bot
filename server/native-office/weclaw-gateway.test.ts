import { expect, test, vi } from "vitest";
import { chooseGatewayListener, verifyGateway } from "./weclaw-gateway.ts";
import { weclawInstallRoot, type GatewaySnapshot } from "./weclaw-gateway-process.ts";

const engine = "C:\\Program Files\\WeClaw Desktop\\resources\\bundled\\opencode\\weclaw-opencode.exe";
const desktop = "C:\\Program Files\\WeClaw Desktop\\WeClaw Desktop.exe";
const daemon = "C:\\Program Files\\WeClaw Desktop\\weclaw-daemon.exe";

function topology(): GatewaySnapshot {
  return { ownerSid: "S-1-owner", sessionId: 1, processes: [
    { pid: 4, parentPid: 1, path: desktop, started: "10", ownerSid: "S-1-owner", sessionId: 1 },
    { pid: 5, parentPid: 4, path: daemon, started: "11", ownerSid: "S-1-owner", sessionId: 1 },
    { pid: 6, parentPid: 5, path: engine, started: "12", ownerSid: "S-1-owner", sessionId: 1, enginePort: 3017 },
  ], listeners: [{ pid: 4, address: "127.0.0.1", port: 8123 }, { pid: 6, address: "::1", port: 3017 }] };
}

test("a root Desktop host and nested engine are proved through their process ancestry", () => {
  const data = topology();
  expect(weclawInstallRoot(engine)).toBe("C:\\Program Files\\WeClaw Desktop");
  expect(chooseGatewayListener(data, engine)).toEqual({ origin: "http://127.0.0.1:8123", identity: `${desktop.toLowerCase()}:4:10:8123:6:12:4:10` });
  data.listeners.push({ pid: 4, address: "::1", port: 8123 });
  expect(chooseGatewayListener(data, engine)).toMatchObject({ origin: "http://127.0.0.1:8123" });
  data.listeners[0]!.pid = 5; data.listeners.pop();
  expect(chooseGatewayListener(data, engine)).toMatchObject({ origin: "http://127.0.0.1:8123", identity: expect.stringContaining(`${daemon.toLowerCase()}:5:11:8123`) });
});

test.each(["outside", "owner", "session", "unrelated", "reused-parent", "public", "wrong-port"])("untrusted gateway topology %s is not fetched", async scenario => {
  const data = topology();
  if (scenario === "outside") data.processes[0]!.path = "C:\\Other\\WeClaw Desktop.exe";
  if (scenario === "owner") data.processes[0]!.ownerSid = "S-1-other";
  if (scenario === "session") data.processes[0]!.sessionId = 2;
  if (scenario === "unrelated") data.processes[1]!.parentPid = 1;
  if (scenario === "reused-parent") data.processes[0]!.started = "99";
  if (scenario === "public") data.listeners[0]!.address = "0.0.0.0";
  if (scenario === "wrong-port") data.processes[2]!.enginePort = 3018;
  expect(chooseGatewayListener(data, engine)).toBeUndefined();
  const fetchImpl = vi.fn();
  await expect(verifyGateway({ boundAccount: "z00123456", signal: new AbortController().signal, prove: async () => chooseGatewayListener(data, engine), fetchImpl })).resolves.toMatchObject({ state: "unavailable", reason: "gateway-unverified" });
  expect(fetchImpl).not.toHaveBeenCalled();
});

test("conflicting listeners are not fetched and restart or port changes invalidate identity", async () => {
  const data = topology(), original = chooseGatewayListener(data, engine);
  data.processes[0]!.started = "9";
  expect(chooseGatewayListener(data, engine)).not.toEqual(original);
  data.listeners[0]!.port++;
  expect(chooseGatewayListener(data, engine)).not.toEqual(original);
  data.listeners.push({ pid: 4, address: "127.0.0.1", port: 8125 });
  expect(chooseGatewayListener(data, engine)).toEqual({ conflict: true });
  const fetchImpl = vi.fn();
  await expect(verifyGateway({ boundAccount: "z00123456", signal: new AbortController().signal, prove: async () => chooseGatewayListener(data, engine), fetchImpl })).resolves.toMatchObject({ state: "rejected", reason: "gateway-unverified" });
  expect(fetchImpl).not.toHaveBeenCalled();
});

test("a matching gateway account passes and a different account or environment is rejected", async () => {
  const prove = async () => ({ origin: "http://127.0.0.1:3008", identity: "bridge:4:10" });
  const signal = new AbortController().signal;
  await expect(verifyGateway({ boundAccount: "Z00123456", signal, prove, fetchImpl: async () => ({ service: "agent-bridge", userId: " z00123456 ", env: "Lab", token: "secret" }) })).resolves.toMatchObject({ state: "verified", env: "lab" });
  await expect(verifyGateway({ boundAccount: "z00123456", boundEnv: "lab", signal, prove, fetchImpl: async () => ({ service: "agent-bridge", userId: "other", env: "lab" }) })).resolves.toMatchObject({ state: "rejected", reason: "account-mismatch" });
  await expect(verifyGateway({ boundAccount: "z00123456", boundEnv: "lab", signal, prove, fetchImpl: async () => ({ service: "agent-bridge", userId: "z00123456", env: "pro" }) })).resolves.toMatchObject({ state: "rejected", reason: "account-mismatch" });
  await expect(verifyGateway({ boundAccount: "z00123456", signal, prove, fetchImpl: async () => ({ service: "other", userId: "z00123456" }) })).resolves.toMatchObject({ state: "rejected", reason: "gateway-unverified" });
});
