import { generateKeyPairSync } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { sources } from "../../scripts/release/connector-apps.ts";
import { buildConnector, signCatalog } from "../../scripts/release/connector-package.ts";
import { readSource } from "../../scripts/release/connector-publish.ts";
import { publicConnectorIds } from "../../shared/connector-packages.ts";
import { nativeSessionTitleFields, mappedSessionTitle, sessionMapping } from "../native-session-mapping.ts";
import { localConnectorGuard } from "../desktop-apps/connector.ts";
import { ConnectorHost } from "./host.ts";
import { activeConnector, switchConnector } from "./runtime.ts";

const { folders } = sources();
const ids = publicConnectorIds.filter(id => id !== "codex" && id !== "codex-desktop" &&
  readSource(folders.get(id)!, id).files["manifest.json"].runtime === "local-app");

afterEach(() => {
  for (const id of publicConnectorIds) switchConnector(id, undefined);
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it("rejects session declarations that select conversation bodies, credentials or control fields", () => {
  expect(ids).toHaveLength(16);
  for (const key of ["text", "message", "token", "id", "cwd", "status", "__proto__", "constructor"]) {
    expect(() => sessionMapping(`Object.assign(() => ({title:["${key}"]}), {operations:["sessionMapping"]})`)).toThrow("Invalid session mapping");
  }
  expect(mappedSessionTitle(Object.create({ title: "prototype" }), ["title"])).toBeUndefined();
});

it.each(ids)("upgrades %s from the legacy contract and accepts a signed field change without restarting", async id => {
  const dataDir = mkdtempSync(join(tmpdir(), "native-upgrade-"));
  onTestFinished(() => rmSync(dataDir, { recursive: true, force: true }));
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const source = { keyId: "fixture", hostVersion: "0.4.0", base: "https://fixture.invalid/", key: publicKey, platform: "win32-x64" };
  vi.stubEnv("NO_PROXY", "fixture.invalid");
  const open = () => new ConnectorHost({ dataDir, source, changed() {} });
  const host = open();
  let sequence = 0;
  const install = async (version: string, field?: string) => {
    const { files, changes } = readSource(folders.get(id)!, id);
    files["manifest.json"].version = version;
    if (field) files["adapter.js"] = `Object.assign((op, input) => op === "sessionMapping" ?
      { title: ["${field}"] } : (${files["adapter.js"]})(op, input), { operations: ["sessionMapping"] })`;
    if (version === "1.1.0") files["adapter.js"] = `(op, input) => (${files["adapter.js"]})(op, input)`;
    const pkg = buildConnector(files, changes, privateKey);
    const catalog = signCatalog({ source: "public", keyId: source.keyId, sequence: ++sequence,
      entries: [pkg.item], revoked: [], issuedAt: Date.now() - 1000, expiresAt: Date.now() + 60000 }, privateKey);
    vi.stubGlobal("fetch", async (url: URL) => {
      if (url.href === source.base + "connectors.json") return Response.json(catalog);
      if (url.href === source.base + pkg.path) return new Response(new Uint8Array(pkg.bytes));
      throw Error("Unexpected request");
    });
    await host.refresh(true);
    const plan = await host.prepare(id);
    if (sequence > 1) expect(plan.addedPermissions).toEqual([]);
    await host.install(id, plan.token, new AbortController().signal);
  };
  await install("1.1.0");
  expect(nativeSessionTitleFields(id)).toBeUndefined();
  const tools = activeConnector(id)!.tools;
  await install("1.2.0");
  const previous = activeConnector(id);
  const guard = localConnectorGuard(id, "session");
  const fields = nativeSessionTitleFields(id)!;
  expect(fields.length).toBeGreaterThan(0);
  const nextField = fields.includes("displayTitle") ? "thread_title" : "displayTitle";
  const title = () => mappedSessionTitle({ [nextField]: "updated" }, nativeSessionTitleFields(id));
  expect(title()).toBeUndefined();
  await expect(install("1.2.1", "cwd")).rejects.toThrow("Invalid session mapping");
  expect(activeConnector(id)).toBe(previous);
  expect(guard()).toBe(true);
  await install("1.2.2", nextField);
  expect(guard()).toBe(false);
  expect(title()).toBe("updated");
  if (id === "grok") expect(nativeSessionTitleFields("cursor")).toEqual([nextField]);
  expect(activeConnector(id)?.tools).toEqual(tools);
  switchConnector(id, undefined);
  const restarted = open();
  expect(title()).toBe("updated");
  restarted.manage(id, "disable");
  expect(title).toThrow("Connection unavailable");
});
