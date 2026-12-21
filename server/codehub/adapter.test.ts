import { generateKeyPairSync } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test, vi } from "vitest";
import { buildConnector } from "../../scripts/release/connector-package.ts";
import { CODEHUB_SITES } from "../../shared/codehub.ts";
import { verifyPackage } from "../connector-packages/format.ts";
import { switchConnector } from "../connector-packages/runtime.ts";
import type { RouteContext } from "../routes/table.ts";
import * as cli from "./cli.ts";
import { identity, materials, project } from "./read.ts";
import { codeHubRoutes } from "./routes.ts";

const { privateKey, publicKey } = generateKeyPairSync("ed25519");
const site = CODEHUB_SITES[0], name = "team/demo";
const script = `(op, input) => {
  if (op !== "read" || /private|token|team|demo|https/i.test(JSON.stringify(input))) throw Error("sensitive");
  const path = [];
  let value = input.shape;
  while (value && typeof value === "object") {
    const [key] = Object.keys(value);
    path.push(key);
    value = value[key];
  }
  return path;
}`;
function fixture(adapter = script) {
  const { item, bytes } = buildConnector({
    "manifest.json": { id: "codehub", source: "enterprise", runtime: "enterprise", minHost: "0.3.0", version: "1.0.0",
      api: 1, entry: "connector.json", platform: "win32-x64", tools: ["read"], dependencies: ["codehub"] },
    "connector.json": { service: "codehub", transport: "native" },
    "adapter.js": adapter,
  }, "Fixture", privateKey);
  const files = verifyPackage(bytes, item, { kind: "enterprise", key: publicKey, base: "https://example.invalid/", keyId: "fixture", hostVersion: "0.3.0", platform: "win32-x64" });
  return { config: files["connector.json"], instance: item.sha256, tools: item.manifest.tools, adapter: files["adapter.js"] };
}

afterEach(() => {
  switchConnector("codehub", undefined);
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

test("a signed enterprise parser supports wrapped results without seeing content or changing project and version checks", async () => {
  const account = { id: 1, username: "private-account" };
  const wrapped = async () => ({ data: { body: account }, token: "private" });
  await expect(identity(wrapped)).rejects.toThrow();
  switchConnector("codehub", fixture());
  expect(await identity(wrapped)).toEqual(account);
  const repo = { id: 123, path_with_namespace: name, web_url: "https://" + site + "/" + name };
  expect(await project(async () => ({ result: repo }), name, site)).toEqual(repo);
  await expect(project(async () => ({ result: repo }), name, CODEHUB_SITES[1])).rejects.toThrow("link");
  const root = repo.web_url + "/merge_requests/1", head = "b".repeat(40), base = "a".repeat(40);
  const refs = { base_sha: base, head_sha: head };
  const read = vi.fn(async (path: string) => {
    if (path.includes("/notes?")) return { payload: { records: [{ body: "private note" }] } };
    if (path.endsWith("/changes")) return { result: { diff_refs: refs, changes: [{ old_path: "example.ts", new_path: "example.ts", diff: "+private" }] } };
    if (path.includes("/repository/files/")) return { data: { content: Buffer.from("private source").toString("base64"), encoding: "base64", file_path: "example.ts", commit_id: head } };
    return { body: { title: "private change", state: "opened", iid: 1, diff_refs: refs, changes_count: 1 } };
  });
  const result = await materials(read, site, name, 123, 1, root);
  expect(result.report).toMatchObject({ files: 1, notes: 1, changed: false, partial: false });
  expect(result.content).toContain("private source");
  expect(read.mock.calls.every(([path]) => path.startsWith("projects/123/"))).toBe(true);
  await expect(materials(async path => path.endsWith("/changes") ? { data: { changes: [], sha: base } } : read(path), site, name, 123, 1, root)).rejects.toThrow("version");
});

test("rejects ambiguous or failed envelopes and adapter attempts to rewrite data or direct reads elsewhere", async () => {
  const user = { id: 1, username: "owner" };
  switchConnector("codehub", fixture());
  await expect(identity(async () => ({ data: user, payload: user }))).rejects.toThrow("format");
  await expect(identity(async () => ({ records: user }))).rejects.toThrow("format");
  await expect(identity(async () => ({ ...user, body: { ...user, id: 2 } }))).rejects.toThrow("format");
  await expect(identity(async () => ({ success: false, data: user }))).rejects.toThrow("format");
  for (const code of ['() => ["__proto__"]', '() => ({id:2,username:"other"})', '() => { throw Error("private"); }']) {
    switchConnector("codehub", fixture(code));
    await expect(identity(async () => ({ data: user }))).rejects.toThrow("format");
  }
});

test("does not dispatch another page or use a stale result when the package changes during an approved read", async () => {
  switchConnector("codehub", fixture());
  const read = vi.fn(async () => {
    switchConnector("codehub", fixture("() => []"));
    return Array.from({ length: 30 }, () => ({ name: "private" }));
  });
  await expect(materials(read, site, name, 1, 1, "CodeHub branches")).rejects.toThrow("denied");
  expect(read).toHaveBeenCalledOnce();
});

test("paused, removed or restricted packages preserve site-specific grants and block discovery, login and reads", async () => {
  const dir = mkdtempSync(join(tmpdir(), "aibot-codehub-connector-"));
  try {
    vi.stubEnv("AI_BOT_TEST_CODEHUB_ORIGIN", "http://127.0.0.1:1");
    const file = join(dir, "codehub.json");
    const sites = CODEHUB_SITES.map((site, i) => ({ site, binding: { user: i + 1, account: "owner" + i,
      projects: [{ name: name + i, id: i + 1 }], grants: [{ bot: "bot" + i, model: "model", origin: "https://example.invalid", key: "grant" + i }] } }));
    const saved = JSON.stringify({ revision: "saved", executable: "fixture.exe", sites });
    writeFileSync(file, saved);
    const command = vi.spyOn(cli, "codeHubCli").mockImplementation((_file, host) => {
      const item = sites.find(item => item.site === host)!;
      return { read: async () => ({ id: item.binding.user, username: item.binding.account }), version: async () => "1.0.0", login: vi.fn() };
    });
    const route = codeHubRoutes({ dir, personal: true, bots: () => [], selection: () => undefined });
    const request = async (action?: string) => {
      const json = vi.fn();
      await route({ path: "/api/codehub", req: { headers: {}, url: "/api/codehub?discover=1" }, res: { setHeader: vi.fn(), once: vi.fn() },
        auth: { kind: "loopback", trust: "owner" }, method: action ? "POST" : "GET", json,
        readBody: async () => ({ action, site, revision: "saved" }) } as unknown as RouteContext);
      return json.mock.calls[0][2];
    };
    expect((await request("checkAll")).connected).toBe(true);
    command.mockClear();
    const installed = fixture();
    for (const unavailable of [null, { ...installed, tools: [] }, { ...installed, adapter: undefined }]) {
      switchConnector("codehub", unavailable);
      expect(await request()).toMatchObject({ configured: true, connected: false, choices: [], sites: sites.map(({ site, binding }) =>
        ({ site, account: binding.account, connected: false, grants: binding.grants, projects: [binding.projects[0].name] })) });
      for (const action of ["scan", "checkAll", "login", "read", "install", "add", "grant"]) expect(await request(action)).toEqual({ error: "denied" });
    }
    expect(command).not.toHaveBeenCalled();
    switchConnector("codehub", installed);
    expect((await request("checkAll")).connected).toBe(true);
    expect(command.mock.calls.map(([, host]) => host)).toEqual([...CODEHUB_SITES]);
    expect(readFileSync(file, "utf8")).toBe(saved);
  } finally { rmSync(dir, { force: true, recursive: true }); }
});
