import { generateKeyPairSync } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { sources } from "../../scripts/release/connector-apps.ts";
import { buildConnector, signCatalog } from "../../scripts/release/connector-package.ts";
import { readSource } from "../../scripts/release/connector-publish.ts";
import { listMessages, openGuard } from "../email/client.ts";
import { receiveText } from "../im-channels/adapter.ts";
import { authorizationUrl } from "../native-office/tmeet-connection.ts";
import { runAdapter } from "./adapter.ts";
import { ConnectorHost } from "./host.ts";
import { activeConnector, switchConnector } from "./runtime.ts";

vi.mock("imapflow", () => ({
  ImapFlow: class {
    mailbox = { exists: 4 };
    on() {}
    async connect() {}
    async getMailboxLock() { return { release() {} }; }
    async search() { return [3, 4, 1, 2]; }
    async *fetch(uids: number[]) {
      for (const uid of uids) yield { uid, envelope: {}, flags: new Set() };
    }
    async logout() {}
  },
}));

async function mailPage() {
  const page = await listMessages({
    address: "fixture@example.invalid", username: "fixture", password: "fixture", connectedAt: 0,
    imap: { host: "imap.example.invalid", port: 993, secure: true },
  }, openGuard, { mailbox: "INBOX", beforeUid: 5, limit: 2 });
  return page.messages.map(message => message.uid);
}

const { folders } = sources();
const legacyReceive = "(_, input) => ({ lines: input.breaks.map(gap => gap.length), quote: -1 })";
const login = "https://meeting.tencent.com/marketplace/tencentmeeting-cli-auth.html?code=fixture";
const cases = [
  { id: "email", legacy: "(_, input) => input.uids.slice(-input.limit)",
    read: mailPage, before: [2, 1], after: [4, 3] },
  { id: "weixin", legacy: legacyReceive,
    read: () => receiveText("weixin", ["A\n", "B"])?.text, before: "A\n\nB", after: "A\nB" },
  { id: "qq", legacy: legacyReceive,
    read: () => receiveText("qq", "text", "q", [{ msg_idx: "q", content: "quoted" }]), before: null, after: { text: "text", quote: "quoted" } },
  { id: "feishu", legacy: legacyReceive,
    read: () => receiveText("feishu", "A\r\nB")?.text, before: "A\n\nB", after: "A\nB" },
  { id: "tmeet", legacy: "() => false",
    read: () => authorizationUrl(`授权链接：${login}\n`), before: undefined, after: login },
] as const;

afterEach(() => {
  for (const { id } of cases) switchConnector(id, undefined);
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it.each(cases)("keeps $id working on a corrupt update and activates its signed source without restarting", async ({ id, legacy, read, before, after }) => {
  const dataDir = mkdtempSync(join(tmpdir(), "script-upgrade-"));
  onTestFinished(() => rmSync(dataDir, { recursive: true, force: true }));
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const source = { keyId: "fixture", hostVersion: "0.4.0", base: "https://fixture.invalid/", key: publicKey, platform: "win32-x64" };
  vi.stubEnv("NO_PROXY", "fixture.invalid");
  vi.stubEnv("AI_BOT_TEST_OFFICE_ORIGIN", "http://127.0.0.1:12345");
  const open = () => new ConnectorHost({ dataDir, source, changed() {} });
  const host = open();
  const { files, changes } = readSource(folders.get(id)!, id);
  const fixture = buildConnector({ ...files, "manifest.json": { ...files["manifest.json"], version: "0.9.0" },
    "adapter.js": legacy }, "Fixture", privateKey);
  const current = buildConnector(files, changes, privateKey);
  let corrupt = false;
  const offer = async (pkg: typeof fixture, sequence: number) => {
    const catalog = signCatalog({ source: "public", keyId: source.keyId, sequence,
      entries: [pkg.item], revoked: [], issuedAt: Date.now() - 1000, expiresAt: Date.now() + 60000 }, privateKey);
    vi.stubGlobal("fetch", async (url: URL) => {
      if (url.href === source.base + "connectors.json") return Response.json(catalog);
      if (url.href !== source.base + pkg.path) throw Error("Unexpected request");
      const bytes = new Uint8Array(pkg.bytes);
      if (corrupt) bytes[0] = 0;
      return new Response(bytes);
    });
    await host.refresh(true);
  };
  const install = async () => {
    const plan = await host.prepare(id);
    if (activeConnector(id)) expect(plan.addedPermissions).toEqual([]);
    await host.install(id, plan.token, new AbortController().signal);
  };

  await offer(fixture, 1);
  await install();
  expect(await read()).toEqual(before);
  const previous = activeConnector(id)!;
  await offer(current, 2);
  corrupt = true;
  await expect(install()).rejects.toMatchObject({ problem: "integrity" });
  expect(activeConnector(id)).toBe(previous);
  expect(await read()).toEqual(before);
  corrupt = false;
  await install();
  expect(activeConnector(id)).toMatchObject({ version: current.item.manifest.version, tools: previous.tools });
  expect(await read()).toEqual(after);
  switchConnector(id, undefined);
  const restarted = open();
  expect(await read()).toEqual(after);
  restarted.manage(id, "disable");
  expect(() => runAdapter(id, "receive", {})).toThrow("Connector paused");
});
