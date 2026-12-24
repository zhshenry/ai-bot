import { execFile } from "node:child_process";
import { createServer } from "node:https";
import { promisify } from "node:util";
import { generateKeyPairSync } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { launchVerificationServer } from "../../scripts/control-ai-bot.ts";
import { stageCatalog } from "../../scripts/release/connector-catalog.ts";
import { enterpriseConnectorIds, type ConnectorPlan } from "../../shared/connector-packages.ts";
import { listenForFetch } from "../testing/http-listen.ts";
import { makeTestTls } from "../testing/test-tls.ts";
import { archive, packagePath, profile, verifyCatalog } from "./format.ts";
import { ConnectorHost, enterpriseSource } from "./host.ts";
import { activeConnector, switchConnector } from "./runtime.ts";
import { mcpConnectorSource, trackConnectorWork } from "./activity.ts";
import { publicConnectorSource } from "./source.ts";

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "enterprise-connector-"));
  const output = join(root, "dist");
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const pem = publicKey.export({ format: "pem", type: "spki" }).toString();
  const keyId = "enterprise-test";
  const config = join(root, "source.json");
  writeFileSync(config, JSON.stringify({ keyId, publicKey: pem, base: "./dist/" }));
  const source = enterpriseSource("0.3.0", config)!;
  const packages = enterpriseConnectorIds.map(id => ({
    files: {
      "manifest.json": { id, version: "1.0.0", source: "enterprise", minHost: "0.2.4", platform: "win32-x64",
        api: 1, entry: "connector.json", ...profile(id) },
      "connector.json": { service: id, transport: "native" }, "adapter.js": "(_, input) => input",
    }, changes: "Fixture",
  }));
  function publish(revoke?: string[]) {
    return stageCatalog({ output, keyId, source: "enterprise", key: privateKey, packages: revoke ? [] : packages, revoke });
  }
  return { root, config, pem, output, source, packages, publish };
}

afterEach(() => {
  vi.unstubAllGlobals();
  for (const id of enterpriseConnectorIds) switchConnector(id, undefined);
});

it("refuses a mismatched offline signing key before generating production files", async context => {
  const f = fixture();
  context.onTestFinished(() => rmSync(f.root, { recursive: true, force: true }));
  const key = join(f.root, "fixture.pem");
  const passphrase = "ephemeral-fixture-only";
  writeFileSync(key, generateKeyPairSync("ed25519").privateKey.export({
    format: "pem", type: "pkcs8", cipher: "aes-256-cbc", passphrase,
  }));
  const run = promisify(execFile);
  await expect(run(process.execPath, ["scripts/release/connector-enterprise.ts", "build", "--output", f.output,
    "--key", key, "--key-id", "enterprise-prod-v1"], { env: { ...process.env, AIBOT_SIGNING_PASSPHRASE: passphrase } }))
    .rejects.toThrow("Production public key mismatch");
});

it("previews a busy legacy source but defers activation until its last task ends", async context => {
  const f = fixture();
  context.onTestFinished(() => rmSync(f.root, { recursive: true, force: true }));
  f.publish();
  const host = new ConnectorHost({ dataDir: f.root, source: f.source, changed() {} });
  const signal = new AbortController().signal;
  let first!: () => void, second!: () => void;
  const id = mcpConnectorSource("office", { command: "node", args: ["native-office-mcp.js", "welink"] });
  const firstTask = trackConnectorWork(id, new Promise<void>(resolve => { first = resolve; }));
  const secondTask = trackConnectorWork(id, new Promise<void>(resolve => { second = resolve; }));
  try {
    const plan = await host.prepare("welink", null);
    expect((await host.status("welink")).inUse).toBe(true);
    expect((await host.status("codehub")).inUse).toBeUndefined();
    await expect(host.prepare("welink")).rejects.toMatchObject({ problem: "inUse" });
    first();
    await firstTask;
    await expect(host.install("welink", plan.token, signal)).rejects.toMatchObject({ problem: "inUse" });
    expect(activeConnector("welink")).toBeUndefined();
    expect((await host.status("welink")).installed).toBeUndefined();
  } finally {
    first();
    second();
    await Promise.all([firstTask, secondTask]);
  }
  expect((await host.status("welink")).inUse).toBeUndefined();
  await host.install("welink", (await host.prepare("welink", null)).token, signal);
  expect((await host.status("welink")).installed?.enabled).toBe(true);
});

it("keeps enterprise identity separate even if an identical key is supplied", context => {
  const f = fixture();
  context.onTestFinished(() => rmSync(f.root, { recursive: true, force: true }));
  f.publish();
  const signed = JSON.parse(readFileSync(join(f.output, "connectors.json"), "utf8"));
  expect(() => verifyCatalog(signed, { ...f.source, kind: "public" })).toThrow();
  const files = f.packages[0].files;
  expect(() => archive.parse({ ...files, "manifest.json": { ...files["manifest.json"], source: "public" } })).toThrow();
  writeFileSync(f.config, JSON.stringify(publicConnectorSource));
  expect(() => enterpriseSource("0.3.0", f.config)).toThrow();
});

it("distinguishes local configuration failures without logging paths or contents", context => {
  const f = fixture();
  context.onTestFinished(() => rmSync(f.root, { recursive: true, force: true }));
  const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
  context.onTestFinished(() => warning.mockRestore());
  for (const path of ["relative.json", "//untrusted/config", "\\\\server\\share\\config"]) {
    expect(() => enterpriseSource("0.3.0", path)).toThrow(/local and absolute/);
    expect(warning).toHaveBeenLastCalledWith("Enterprise connector configuration: invalid path");
  }
  expect(() => enterpriseSource("0.3.0", join(f.root, "absent"))).toThrow();
  expect(warning).toHaveBeenLastCalledWith("Enterprise connector configuration: missing");
  writeFileSync(f.config, "not-json-private-value");
  expect(() => enterpriseSource("0.3.0", f.config)).toThrow();
  expect(warning).toHaveBeenLastCalledWith("Enterprise connector configuration: invalid JSON");
  writeFileSync(f.config, "{}");
  expect(() => enterpriseSource("0.3.0", f.config)).toThrow();
  expect(warning).toHaveBeenLastCalledWith("Enterprise connector configuration: invalid source or public key");
});

it("checks the company network before catalog and asset reads and keeps the old instance on failure", async context => {
  const f = fixture();
  context.onTestFinished(() => rmSync(f.root, { recursive: true, force: true }));
  f.publish();
  let online = false;
  let login = false;
  const requests: string[] = [];
  const base = "https://internal.invalid/apps/";
  vi.stubGlobal("fetch", async (url: URL, options: RequestInit) => {
    expect(url.href.startsWith(base)).toBe(true);
    expect(options.redirect).toBe("error");
    expect(options.credentials).toBe("omit");
    const path = url.href.slice(base.length);
    requests.push(path);
    return new Response(login ? "<html>Sign in</html>" : new Uint8Array(readFileSync(join(f.output, path))));
  });
  const host = new ConnectorHost({ dataDir: f.root, source: { ...f.source, base, company: async () => online }, changed() {} });
  await host.refresh();
  expect((await host.status("codehub")).offline).toBe(true);
  expect((await host.status("codehub")).problem).toBe("companyNetwork");
  expect(requests).toEqual([]);
  online = true;
  const cancelled = await host.prepare("codehub");
  expect((await host.status("codehub")).problem).toBeUndefined();
  host.manage("codehub", "cancel", cancelled.token);
  expect(requests).toEqual(["connectors.json"]);
  const install = async () => host.install("codehub", (await host.prepare("codehub")).token, new AbortController().signal);
  await install();
  const before = activeConnector("codehub");
  expect(before?.tools).toEqual(["read"]);
  f.packages[0].files["manifest.json"].version = "1.0.1";
  const next = f.publish();
  await host.refresh(true);
  const file = join(f.output, packagePath(next.entries[0]));
  const correct = readFileSync(file);
  writeFileSync(file, "bad");
  await expect(install()).rejects.toThrow();
  expect(activeConnector("codehub")).toBe(before);
  writeFileSync(file, correct);
  await install();
  expect((await host.status("codehub")).installed?.version).toBe("1.0.1");
  login = true;
  await host.refresh(true);
  expect((await host.status("codehub")).offline).toBe(true);
  expect(activeConnector("codehub")?.tools).toEqual(["read"]);
  login = false;
  f.publish([next.entries[0].sha256]);
  await host.refresh(true);
  expect(activeConnector("codehub")).toBeNull();
  expect((await host.status("codehub")).installed?.revoked).toBe(true);
});

it("checks the exact hosted catalog and packages and rejects a login page with HTTP 200", async context => {
  const f = fixture();
  context.onTestFinished(() => rmSync(f.root, { recursive: true, force: true }));
  const tls = makeTestTls(f.root);
  if (!tls) return context.skip("OpenSSL is required for the loopback HTTPS fixture");
  const catalog = f.publish();
  const paths = ["connectors.json", ...catalog.entries.map(packagePath)];
  const requests: string[] = [];
  let login = false;
  const server = createServer(tls, (req, res) => {
    const path = req.url!.slice(1);
    requests.push(path);
    if (!paths.includes(path) || req.headers.cookie || req.headers.authorization) return res.writeHead(403).end();
    res.end(login ? "<html>login</html>" : readFileSync(join(f.output, path)));
  });
  await listenForFetch(server);
  context.onTestFinished(() => { server.closeAllConnections(); server.close(); });
  const addr = server.address();
  if (!addr || typeof addr === "string") throw new Error("Missing local fixture port");
  writeFileSync(join(f.root, "enterprise.json"), JSON.stringify({ publicKey: f.pem, keyId: "enterprise-test",
    base: "https://127.0.0.1:" + addr.port + "/" }));
  const check = () => promisify(execFile)(process.execPath, ["scripts/release/connector-enterprise.ts", "probe", "--output", f.root],
    { windowsHide: true, env: { ...process.env, NODE_EXTRA_CA_CERTS: tls.certPath } });
  await check();
  expect(requests).toEqual(paths);
  login = true;
  await expect(check()).rejects.toThrow("Remote mismatch");
}, 30000);

it("manages all three offline packages through an isolated owner server without a public source", async context => {
  const f = fixture();
  context.onTestFinished(() => rmSync(f.root, { recursive: true, force: true }));
  f.publish();
  const server = await launchVerificationServer(process.env, undefined, undefined, undefined, undefined, undefined,
    [], undefined, undefined, undefined, { directory: f.output, publicKey: f.pem });
  context.onTestFinished(() => server.close());
  const origin = server.info.url;
  async function api(path: string, body?: unknown, status = 200) {
    const response = await fetch(origin + "/api/" + path, { method: body ? "POST" : "GET",
      headers: { origin, "content-type": "application/json" }, body: JSON.stringify(body) });
    const result = await response.json();
    expect(response.status, path + " " + JSON.stringify(result).slice(0, 140)).toBe(status);
    return result;
  }
  expect(await api("mcp/servers")).toMatchObject({ enterpriseConnectorPackages: true });
  expect(await api("connector-packages/github")).toEqual({ configured: false });
  expect(await api("connector-packages?includeAvailable=1&source=public")).toEqual({ packages: {} });
  expect(await api("connector-packages?includeAvailable=1&source=enterprise&refresh=1")).toEqual({
    packages: Object.fromEntries(enterpriseConnectorIds.map(id => [id, expect.objectContaining({
      available: expect.objectContaining({ version: "1.0.0" }), removed: false,
    })])),
  });
  for (const id of enterpriseConnectorIds) {
    const path = "connector-packages/" + id;
    await api(path, { action: "install", token: "missing" }, 409);
    const plan = await api(path, { action: "prepare" }) as ConnectorPlan;
    expect(plan.source).toBe("enterprise");
    expect(await api(path, { action: "install", token: plan.token })).toMatchObject({ installed: { enabled: true, version: "1.0.0" } });
    expect(await api(path, { action: "disable" })).toMatchObject({ installed: { enabled: false } });
    expect(await api(path, { action: "enable" })).toMatchObject({ installed: { enabled: true } });
    expect(await api(path, { action: "uninstall" })).toMatchObject({ removed: true });
  }
}, 90000);
