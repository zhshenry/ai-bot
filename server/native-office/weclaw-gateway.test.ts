import { expect, test, vi } from "vitest";
import { chooseGatewayListener, verifyGateway } from "./weclaw-gateway.ts";

const engine = "C:\\WeClaw\\opencode\\weclaw-opencode.exe";

test("gateway listeners stay inside the install tree and conflicts are not fetched", async () => {
  expect(chooseGatewayListener([
    { pid: 4, path: "C:\\WeClaw\\bridge\\agent-bridge.exe", address: "127.0.0.1", port: 3008, started: "10" },
    { pid: 9, path: "C:\\Other\\dev.exe", address: "127.0.0.1", port: 3008, started: "10" },
  ], engine)).toEqual({ origin: "http://127.0.0.1:3008", identity: "c:\\weclaw\\bridge\\agent-bridge.exe:4:10" });
  expect(chooseGatewayListener([
    { pid: 4, path: "C:\\WeClaw\\bridge\\agent-bridge.exe", address: "127.0.0.1", port: 3008, started: "10" },
    { pid: 5, path: "C:\\WeClaw\\bridge\\agent-bridge.exe", address: "127.0.0.1", port: 3009, started: "11" },
  ], engine)).toEqual({ conflict: true });
  const fetchImpl = vi.fn();
  await expect(verifyGateway({ boundAccount: "z00123456", signal: new AbortController().signal, prove: async () => ({ conflict: true }), fetchImpl })).resolves.toMatchObject({ state: "rejected", reason: "gateway-unverified" });
  expect(fetchImpl).not.toHaveBeenCalled();
  expect(chooseGatewayListener([{ pid: 8, path: "C:\\WeClaw\\bridge\\unrelated.exe", address: "127.0.0.1", port: 3008, started: "10" }], engine)).toBeUndefined();
  expect(chooseGatewayListener([3008, 8003].map(port => ({ pid: 4, path: "C:\\WeClaw\\bridge\\agent-bridge.exe", address: "127.0.0.1", port, started: "10" })), engine)).toEqual({ conflict: true });
});

test("a matching gateway account passes and a different account or environment is rejected", async () => {
  const prove = async () => ({ origin: "http://127.0.0.1:3008", identity: "bridge:4:10" });
  const signal = new AbortController().signal;
  await expect(verifyGateway({ boundAccount: "Z00123456", signal, prove, fetchImpl: async () => ({ service: "agent-bridge", userId: " z00123456 ", env: "Lab", token: "secret" }) })).resolves.toMatchObject({ state: "verified", env: "lab" });
  await expect(verifyGateway({ boundAccount: "z00123456", boundEnv: "lab", signal, prove, fetchImpl: async () => ({ service: "agent-bridge", userId: "other", env: "lab" }) })).resolves.toMatchObject({ state: "rejected", reason: "account-mismatch" });
  await expect(verifyGateway({ boundAccount: "z00123456", boundEnv: "lab", signal, prove, fetchImpl: async () => ({ service: "agent-bridge", userId: "z00123456", env: "pro" }) })).resolves.toMatchObject({ state: "rejected", reason: "account-mismatch" });
  await expect(verifyGateway({ boundAccount: "z00123456", signal, prove, fetchImpl: async () => ({ service: "other", userId: "z00123456" }) })).resolves.toMatchObject({ state: "rejected", reason: "gateway-unverified" });
});
