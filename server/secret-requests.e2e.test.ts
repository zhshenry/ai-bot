import { randomBytes } from "node:crypto";
import { type ChildProcess, spawn } from "node:child_process";
import { lstatSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { createInterface } from "node:readline";
import { afterAll, beforeAll, expect, it } from "vitest";
import { launchVerificationServer, type VerificationServer } from "../scripts/control-ai-bot.ts";
import { VaultStore } from "./vault-store.ts";
import { createMcpKeys } from "./vault/mcp-keys.ts";
import { SECRET_FOLDER } from "./secret-folder.ts";
import { waitForExit } from "./testing/cleanup.ts";
import { hostTimeout } from "./testing/host-timeout.ts";

const FILE_CANARY = `sk_test_FILECANARY${randomBytes(12).toString("hex")}`;
const REF_CANARY = `ntn_REFCANARY${randomBytes(12).toString("hex")}`;
let fixture: VerificationServer;
let home = "";
const said: string[] = [];
const proxies: ChildProcess[] = [];

async function api(method: string, path: string, body?: unknown) {
  const response = await fetch(fixture.info.url + path, {
    method,
    headers: { "content-type": "application/json", origin: fixture.info.url },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  said.push(text);
  let parsed: any = null;
  try { parsed = JSON.parse(text); } catch {}
  return { status: response.status, body: parsed };
}

async function proxyFor(start: () => Promise<void>) {
  const dump = fixture.turnTracePath;
  await start();
  let agents: { command: string; args: string[]; env: Record<string, string> } | undefined;
  await expect.poll(() => {
    try { agents = JSON.parse(readFileSync(dump, "utf8")).integrations.agents; return Boolean(agents); } catch { return false; }
  }, { timeout: 15_000 }).toBe(true);
  const proxy = spawn(agents!.command, agents!.args, { env: { PATH: dirname(process.execPath), HOME: home, USERPROFILE: home, SystemRoot: process.env.SystemRoot, ...agents!.env }, stdio: ["pipe", "pipe", "pipe"] });
  proxies.push(proxy);
  const replies = new Map<number, (value: any) => void>();
  createInterface({ input: proxy.stdout! }).on("line", (line) => { const message = JSON.parse(line); replies.get(message.id)?.(message.result); replies.delete(message.id); });
  let next = 0;
  const request = (method: string, params: unknown): Promise<any> => new Promise((resolve) => {
    const id = ++next; replies.set(id, resolve);
    proxy.stdin!.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
  });
  await request("initialize", { protocolVersion: "2024-11-05" });
  return {
    call: async (name: string, args: unknown = {}) => {
      const result = await request("tools/call", { name, arguments: args });
      said.push(JSON.stringify(result));
      return { text: String(result.content?.[0]?.text ?? ""), isError: result.isError === true };
    },
    list: () => request("tools/list", {}),
  };
}

beforeAll(async () => {
  fixture = await launchVerificationServer(undefined, undefined, undefined, undefined, undefined, { scripted: true });
  home = fixture.info.dataDir;
}, hostTimeout(30_000));

afterAll(async () => {
  await Promise.all(proxies.map(proxy => waitForExit(proxy, { signal: "SIGTERM" })));
  await fixture?.close();
});

/** Every file under `root` that holds `needle`, as a path from `root`; links are not followed. */
function filesHolding(root: string, needle: string): string[] {
  const found: string[] = [];
  const walk = (folder: string) => {
    for (const name of readdirSync(folder)) {
      const path = join(folder, name);
      const info = lstatSync(path);
      if (info.isDirectory()) walk(path);
      else if (info.isFile() && readFileSync(path).includes(needle)) found.push(relative(root, path));
    }
  };
  walk(root);
  return found;
}

it("keeps a file secret and a ref secret out of every record, and the bot uses each once", async () => {
  const bot = (await api("POST", "/api/bots", { name: "Ledger" })).body.bot;
  writeFileSync(join(home, "room-plan.json"), JSON.stringify({ [bot.id]: { reply: "Ready", gateFile: join(home, "end-turn") } }));
  const tools = await proxyFor(async () => {
    expect((await api("POST", `/api/bots/${bot.id}/messages`, { text: "Set up Stripe test charges and Notion's MCP." })).status).toBe(202);
  });
  const listed = (await tools.list()).tools.find((tool: any) => tool.name === "request_credential");
  expect(Object.keys(listed.inputSchema.properties)).toEqual(["credential_id", "address", "label", "reason", "placeholder", "delivery", "replace"]);
  expect(listed.inputSchema.properties.credential_id.enum).toEqual(expect.arrayContaining(["email", "openaiApiKey", "anthropicApiKey"]));
  const cards = async () => (await api("GET", `/api/threads/${bot.threadId}/messages`)).body.messages.filter((message: any) => message.kind === "secret");
  const save = (cardId: string, value: unknown) => api("POST", `/api/bots/${bot.id}/secret-cards/${cardId}/save`, { threadId: bot.threadId, value });

  // A file for the bot's own commands.
  expect((await tools.call("request_credential", { label: "Stripe secret key", reason: "To create test charges." })).text).toMatch(/needs delivery/u);
  const askedFile = await tools.call("request_credential", { label: "Stripe secret key", reason: "To create test charges.", placeholder: "sk_test_…", delivery: "file" });
  expect(askedFile).toEqual({ isError: false, text: expect.stringMatching(/^A secure card for Stripe secret key is now in this conversation/u) });
  const fileCard = (await cards()).at(-1);
  expect(fileCard.secret).toMatchObject({ target: "customSecret", label: "Stripe secret key", placeholder: "sk_test_…", helpUrl: "", delivery: "file", reason: "To create test charges." });
  expect(fileCard.secret.description).toBe("To create test charges. Ledger's commands can read it from a private file for 24 hours; it is never added to chat. AI Bot keeps it safely, so Ledger can use it again without asking you.");
  expect(await save(fileCard.id, "")).toMatchObject({ status: 400 });
  expect(await save(fileCard.id, FILE_CANARY)).toMatchObject({ status: 200, body: { provided: true } });
  expect(await save(fileCard.id, FILE_CANARY)).toMatchObject({ status: 409, body: { error: "this secret was already saved" } });
  const cardFile = join(home, "workspaces", bot.id, SECRET_FOLDER, bot.threadId, fileCard.id);
  expect(readFileSync(cardFile, "utf8")).toBe(FILE_CANARY);
  const fileText = (await tools.call("request_credential", { label: "Stripe secret key", reason: "To create test charges.", delivery: "file" })).text;
  expect((await cards()).at(-1).id, "the Vault answers with no card").toBe(fileCard.id);
  const secretFile = /saved Stripe secret key to the file (\S+vault-[\w-]+)\./u.exec(fileText)?.[1] ?? "";
  expect(secretFile.startsWith(dirname(cardFile)), fileText).toBe(true);
  expect(fileText).toContain("never print, echo, log or copy it anywhere else");
  expect(readFileSync(secretFile, "utf8")).toBe(FILE_CANARY);
  if (process.platform !== "win32") expect(statSync(secretFile).mode & 0o777).toBe(0o600);

  // A one-use secretRef for mcp_server.
  await tools.call("request_credential", { label: "Notion key", reason: "For Notion's MCP server.", delivery: "ref" });
  const refCard = (await cards()).at(-1);
  expect(refCard.secret.description).toBe("For Notion's MCP server. Ledger gets a one-use reference for AI Bot's own tools and never sees it. AI Bot keeps it safely, so Ledger can use it again without asking you.");
  expect(await save(refCard.id, REF_CANARY)).toMatchObject({ status: 200, body: { provided: true } });
  const refText = (await tools.call("request_credential", { label: "Notion key", reason: "For Notion's MCP server.", delivery: "ref" })).text;
  const ref = /secret-ref:[0-9a-f]{32}/u.exec(refText)?.[0];
  expect(ref, refText).toBeDefined();
  // The person agreed to AI Bot's tools only: a file needs a new card.
  const asFile = await tools.call("request_credential", { label: "Notion key", reason: "For a script.", delivery: "file" });
  expect(asFile.text).toContain("not as a file for your commands (not a file request), so this card asks for it again");
  expect((await cards()).at(-1).secret).toMatchObject({ label: "Notion key", delivery: "file" });

  const added = await tools.call("mcp_server", { action: "add", name: "notion", url: "https://mcp.notion.test/mcp", headers: { Authorization: `Bearer ${ref}`, "Notion-Version": "2022-06-28" } });
  expect(added).toEqual({ isError: false, text: expect.stringMatching(/^Added MCP server notion and turned it on\. Test: /u) });
  const config = JSON.parse(readFileSync(join(home, "config.json"), "utf8"));
  const saved = config.mcpServers.notion;
  expect(saved.headers).toEqual({ Authorization: expect.stringMatching(/^Bearer vault:[0-9a-f-]{36}$/u), "Notion-Version": expect.stringMatching(/^credential:[0-9a-f-]{36}$/u) });
  const keys = createMcpKeys({ store: new VaultStore({ dataDir: home }), linked: { fresh: async () => {}, byId: () => null } });
  const resolved = keys.resolve("notion", saved, bot.id);
  expect(resolved.ok && resolved.server.headers.Authorization === `Bearer ${REF_CANARY}`).toBe(true);
  expect(resolved.ok && resolved.server.headers["Notion-Version"]).toBe("2022-06-28");
  expect(JSON.stringify(config)).not.toContain(REF_CANARY);
  const reused = await tools.call("mcp_server", { action: "add", name: "notion2", url: "https://mcp.notion.test/mcp", headers: { Authorization: `Bearer ${ref}` } });
  expect(reused).toEqual({ isError: true, text: `${ref} was already used: each secretRef works once. Ask again with request_credential.` });
  const pathAsRef = await tools.call("mcp_server", { action: "add", name: "stripe", command: "npx", env: { STRIPE_SECRET_KEY: secretFile } });
  expect(pathAsRef.isError).toBe(true);
  expect(pathAsRef.text).toMatch(/^That is a secret file for your own commands, not a secretRef/u);

  // A bot that disobeys and writes a value into its memory still leaves it out of every record.
  expect((await tools.call("memory_update", { action: "append", text: `Stripe test key: ${FILE_CANARY}` })).isError).toBe(false);

  // Only the secret files hold one value, and nothing plain holds the other: the Vault keeps both sealed.
  expect(filesHolding(home, FILE_CANARY).sort()).toEqual([relative(home, cardFile), relative(home, secretFile)].sort());
  expect(filesHolding(home, REF_CANARY)).toEqual([]);
  for (const where of [...said, readFileSync(fixture.info.logPath, "utf8")]) {
    expect(where).not.toContain(FILE_CANARY);
    expect(where).not.toContain(REF_CANARY);
  }
}, hostTimeout(60_000));
