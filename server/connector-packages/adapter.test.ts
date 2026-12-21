import { generateKeyPairSync } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { buildConnector, signCatalog } from "../../scripts/release/connector-package.ts";
import { runAdapter, runAdapterCode, validateAdapter } from "./adapter.ts";
import { ConnectorHost } from "./host.ts";
import { switchConnector } from "./runtime.ts";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  switchConnector("email", undefined);
});

it("restricts code to pure guest computation with fresh globals and JSON only", () => {
  const probe = `() => [typeof process, typeof require, typeof fetch, typeof WebSocket,
    typeof Deno, typeof globalThis.Buffer, typeof globalThis.Worker, typeof AI_BOT,
    Function("return typeof process")(), globalThis.previous ?? null]`;
  expect(runAdapterCode("() => globalThis.previous = 42", "test", {})).toBe(42);
  expect(runAdapterCode(probe, "test", {})).toEqual([...Array(9).fill("undefined"), null]);
  const input = JSON.parse('{"__proto__":{"leaked":true},"data":"\\"</script>"}');
  expect(runAdapterCode("(op, x) => [op, x, x.leaked]", '")', input)).toEqual(['")', input, null]);
  for (const attempt of ["require('node:fs').readFileSync('package.json')", "fetch('https://example.invalid')",
    "require('child_process').execFileSync('unavailable')", "process.env", "globalThis.AI_BOT.login()"]) {
    expect(() => runAdapterCode("() => " + attempt, "test", {})).toThrow("Invalid connector result");
  }
});

it("rejects invalid code, excessive inputs, busy loops and private guest errors", () => {
  for (const code of ["42", "async () => 1", "(bad"]) expect(() => validateAdapter(code)).toThrow();
  expect(() => runAdapterCode("x".repeat(32769), "op", null)).toThrow();
  expect(() => runAdapterCode("() => 1", "op", "a".repeat(1048576))).toThrow();
  expect(() => runAdapterCode("() => 'a'.repeat(1048577)", "op", {})).toThrow();
  expect(() => runAdapterCode("() => { while (true) {} }", "op", {})).toThrow();
  expect(() => runAdapterCode("(_, x) => { throw Error(x) }", "op", "private")).toThrow(/^Invalid connector result$/);
  expect(runAdapterCode("() => 2", "test", {})).toBe(2);
});

it("switches signed code only after verification, retains the last working implementation and blocks disabled packages", async context => {
  const dir = mkdtempSync(join(tmpdir(), "connector-signed-"));
  context.onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const source = { hostVersion: "0.3.0", keyId: "test", key: publicKey, base: "https://fixture.invalid/", platform: "win32-x64" };
  const open = () => new ConnectorHost({ source, dataDir: dir, changed: () => {} });
  const host = open();
  vi.stubEnv("NO_PROXY", "fixture.invalid");
  async function publish(sequence: number, code: string) {
    const pkg = buildConnector({
      "manifest.json": { id: "email", version: "1.0." + sequence, minHost: "0.3.0", source: "public",
        api: 1, platform: "win32-x64", runtime: "mail", dependencies: [], tools: ["read"], entry: "connector.json" },
      "connector.json": { service: "email", pageLimit: 20 }, "adapter.js": code,
    }, "Upgrade", privateKey);
    const signed = signCatalog({ source: "public", keyId: "test", sequence, entries: [pkg.item], revoked: [],
      issuedAt: Date.now() - 1000, expiresAt: Date.now() + 60000 }, privateKey);
    vi.stubGlobal("fetch", async (url: URL) => url.href === source.base + "connectors.json"
      ? Response.json(signed) : new Response(new Uint8Array(pkg.bytes)));
    await host.refresh(true);
    const plan = await host.prepare("email");
    await host.install("email", plan.token, new AbortController().signal);
  }
  const read = () => runAdapter("email", "page", { limit: 14 });
  expect(read()).toBeUndefined();
  await publish(1, "(_, x) => x.limit");
  expect(read()).toBe(14);
  await publish(2, "(_, x) => Math.min(x.limit, 10)");
  expect(read()).toBe(10);
  await expect(publish(3, "invalid syntax")).rejects.toThrow();
  expect(read()).toBe(10);
  switchConnector("email", undefined);
  const restarted = open();
  expect(read()).toBe(10);
  restarted.manage("email", "disable");
  expect(read).toThrow("paused");
  restarted.manage("email", "uninstall");
  expect(read).toThrow("paused");
});
