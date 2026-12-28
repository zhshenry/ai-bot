import { generateKeyPairSync } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { buildConnector, signCatalog } from "../../scripts/release/connector-package.ts";
import { readSource } from "../../scripts/release/connector-publish.ts";
import { codexAdapter } from "../codex-adapter.ts";
import { localConnectorGuard } from "../desktop-apps/connector.ts";
import { PublicConnectorStore } from "./store.ts";
import { ConnectorHost } from "./host.ts";
import { activeConnector, switchConnector } from "./runtime.ts";

const ids = ["codex", "codex-desktop"] as const;
type Id = typeof ids[number];

afterEach(() => {
  for (const id of ids) switchConnector(id, undefined);
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it.each(ids)("selects compatible %s packages and preserves the existing connection across host versions", async id => {
  const dir = mkdtempSync(join(tmpdir(), "codex-compat-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const source = { keyId: "fixture", hostVersion: "0.4.0", base: "https://fixture.invalid/", key: publicKey, platform: "win32-x64" };
  const folder = id === "codex" ? "cli" : "desktop";
  const { files, changes } = readSource(join("connector-sources/apps/codex/connectors", folder), id);
  const previous = buildConnector(files, changes, privateKey);
  Object.assign(files["manifest.json"], { version: "2.0.0", minHost: "0.5.0" });
  const next = buildConnector(files, changes, privateKey);
  const signed = signCatalog({ source: "public", keyId: source.keyId, sequence: 1, revoked: [], entries: [next.item],
    versions: [previous.item], issuedAt: Date.now() - 1000, expiresAt: Date.now() + 60000 }, privateKey);
  vi.stubEnv("NO_PROXY", "fixture.invalid");
  vi.stubGlobal("fetch", async (url: URL) => {
    const pkg = [previous, next].find(item => url.href === source.base + item.path);
    if (!pkg) throw Error("Unexpected request");
    return new Response(new Uint8Array(pkg.bytes));
  });
  const older = new PublicConnectorStore(dir, source, id);
  older.acceptCatalog(signed);
  expect(older.offer()?.manifest.version).toBe(previous.item.manifest.version);
  await older.install(older.prepare().token, AbortSignal.timeout(5000));
  const newer = new PublicConnectorStore(dir, { ...source, hostVersion: "0.5.0" }, id);
  expect(newer.status()).toMatchObject({ version: previous.item.manifest.version, enabled: true });
  expect(newer.offer()?.manifest.version).toBe("2.0.0");
  expect(() => newer.prepare(false, "0.0.1")).toThrow();
  await newer.install(newer.prepare(false, previous.item.manifest.version).token, AbortSignal.timeout(5000));
  expect(newer.status()).toMatchObject({ version: "2.0.0", enabled: true });
});

it.each(ids)("updates only the signed %s mapping after a title rename", async id => {
  const dataDir = mkdtempSync(join(tmpdir(), "codex-isolation-"));
  onTestFinished(() => rmSync(dataDir, { recursive: true, force: true }));
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const source = { keyId: "fixture", hostVersion: "0.4.0-rc.5", base: "https://fixture.invalid/", key: publicKey, platform: "win32-x64" };
  const open = () => new ConnectorHost({ dataDir, source, changed() {} });
  const host = open();
  const other = id === "codex" ? "codex-desktop" : "codex";
  const build = (target: Id, update?: "malformed" | "renamed") => {
    const folder = target === "codex" ? "cli" : "desktop";
    const { files, changes } = readSource(join("connector-sources/apps/codex/connectors", folder), target);
    if (update) {
      const manifest = files["manifest.json"];
      const [major, minor, patch] = manifest.version.split(".").map(Number);
      manifest.version = [major, minor, patch + (update === "malformed" ? 1 : 2)].join(".");
      const extra = update === "malformed" ? 'status: ["cwd"]' : 'title: ["displayTitle", "name", "preview"]';
      files["adapter.js"] = `Object.assign((op, input) => {
        const result = (${files["adapter.js"]})(op, input);
        return op === "codexMapping" ? { ...result, ${extra} } : result;
      }, { operations: ["codexMapping"] })`;
    }
    return buildConnector(files, changes, privateKey);
  };
  const sibling = build(other);
  const publish = (sequence: number, pkg: typeof sibling, corrupted = false) => {
    const signed = signCatalog({ source: "public", keyId: source.keyId, sequence, revoked: [],
      entries: [pkg.item, sibling.item], issuedAt: Date.now() - 1000, expiresAt: Date.now() + 60000 }, privateKey);
    vi.stubGlobal("fetch", async (url: URL) => {
      if (url.href === source.base + "connectors.json") return Response.json(signed);
      for (const item of [pkg, sibling]) if (url.href === source.base + item.path) {
        const bytes = new Uint8Array(item.bytes);
        if (corrupted) bytes[0] ^= 1;
        return new Response(bytes);
      }
      throw Error("Unexpected request");
    });
    return host.refresh(true);
  };
  vi.stubEnv("NO_PROXY", "fixture.invalid");
  const install = async (target: Id) => {
    const plan = await host.prepare(target);
    if (activeConnector(target)) expect(plan.addedPermissions).toEqual([]);
    return host.install(target, plan.token, new AbortController().signal);
  };
  const row = { id: "original", cwd: "C:/mock", displayTitle: "new title", modelProvider: "fixture" };
  const title = (target: Id) => codexAdapter(target).thread(row).name;
  await publish(1, build(id));
  await install(id);
  await install(other);
  const previous = activeConnector(id)!;
  const otherBefore = activeConnector(other)!;
  expect(title(id)).not.toBe(row.displayTitle);
  const guard = localConnectorGuard(id, "session");
  const siblingGuard = localConnectorGuard(other, "session");
  await publish(2, build(id, "malformed"));
  await expect(install(id)).rejects.toThrow("Invalid Codex mapping");
  expect(activeConnector(id)).toBe(previous);
  const update = build(id, "renamed");
  await publish(3, update, true);
  await expect(install(id)).rejects.toThrow();
  expect(activeConnector(id)).toBe(previous);
  expect(title(id)).not.toBe(row.displayTitle);
  expect(guard()).toBe(true);
  await publish(4, update);
  await install(id);
  expect(title(id)).toBe(row.displayTitle);
  expect(title(other)).not.toBe(row.displayTitle);
  expect(guard()).toBe(false);
  expect(siblingGuard()).toBe(true);
  expect(activeConnector(other)).toBe(otherBefore);
  expect(activeConnector(id)?.tools).toEqual(previous.tools);
  for (const target of ids) switchConnector(target, undefined);
  const restarted = open();
  expect(title(id)).toBe(row.displayTitle);
  expect(activeConnector(other)).toEqual(otherBefore);
  restarted.manage(id, "disable");
  expect(() => title(id)).toThrow();
  expect(title(other)).not.toBe(row.displayTitle);
});
