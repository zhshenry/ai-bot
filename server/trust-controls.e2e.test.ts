import { createHash, randomBytes } from "node:crypto";
import { afterAll, beforeAll, expect, it } from "vitest";
import { launchVerificationServer, type VerificationServer } from "../scripts/control-ai-bot.ts";
import { piTaskFixture } from "./testing/pi-task-fixture.ts";

const owner = randomBytes(32).toString("base64url");
const key = randomBytes(32).toString("base64url");
let fixture: VerificationServer;
let member: string;
const api = async (method: string, path: string, body?: unknown, token?: string) => {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (token) headers.authorization = `Bearer ${token}`;
  else Object.assign(headers, { "x-ai-bot-desktop-owner": owner, "sec-fetch-site": "same-origin", "sec-fetch-mode": "cors", "sec-fetch-dest": "empty", origin: fixture.info.url });
  const response = await fetch(fixture.info.url + path, {
    method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(20_000),
  });
  return { status: response.status, body: await response.json() as any };
};
const bot = async (name: string) => {
  const created = await api("POST", "/api/bots", { name });
  expect(created.status).toBe(201);
  expect((await api("PATCH", `/api/bots/${created.body.bot.id}`, { approvalMode: "ask" })).status).toBe(200);
  return created.body.bot;
};
const mint = async (botId: string, threadId: string, kind: string) => {
  const response = await fetch(fixture.info.url + "/api/testing/internal-capability", {
    method: "POST", headers: { "content-type": "application/json", "x-ai-bot-test-capability": key },
    body: JSON.stringify({ botId, threadId, kind }),
  });
  expect(response.status).toBe(201);
  return (await response.json() as { token: string }).token;
};
const cards = async (thread: string) => (await api("GET", `/api/threads/${thread}/messages?limit=100`)).body.messages as any[];

beforeAll(async () => {
  fixture = await launchVerificationServer({ AI_BOT_TEST_DESKTOP_OWNER_TOKEN: owner, AI_BOT_TEST_INTERNAL_CAPABILITY_KEY: key },
    undefined, undefined, undefined, undefined, { scripted: true });
  const verifier = randomBytes(32).toString("base64url");
  const login = (path: string, body: unknown) => fetch(fixture.info.url + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const request = await login("/api/auth/cli-login", { scope: "client", label: "Trust controls reader", verifierHash: createHash("sha256").update(verifier).digest("base64url") });
  expect(request.status).toBe(201);
  const { id } = await request.json() as { id: string };
  expect((await api("POST", `/api/auth/cli-login/${id}/allow`, {})).status).toBe(200);
  const response = await login(`/api/auth/cli-login/${id}`, { verifier });
  expect(response.status).toBe(200);
  const signedIn = await response.json() as { token: string; session: { scopes: string[] } };
  expect(signedIn.session.scopes).toEqual(["client"]);
  member = signedIn.token;
}, 60_000);
afterAll(async () => { await fixture?.close(); });

it("refuses mail and upload calls through the retired relay", async () => {
  const b = await bot("Retired relay client");
  const token = await mint(b.id, b.threadId, "connectors");
  for (const name of ["GMAIL_SEND_EMAIL", "GMAIL_CREATE_EMAIL_DRAFT", "COMPOSIO_MULTI_EXECUTE_TOOL"]) {
    const result = await api("POST", "/api/internal/connectors/mcp", { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: {} } }, token);
    expect(result.status).toBe(410);
  }
  expect((await cards(b.threadId)).some(message => message.card?.outboundRequest)).toBe(false);
});

it.each(["approve", "stop"])("settles only the source execution on %s and keeps the main chat idle", async action => {
  const b = await bot("Local approval " + action);
  const tasks = piTaskFixture(fixture.info.dataDir, api);
  const lane = await tasks.completedTask(b.id, "Local execution");
  tasks.setPlan(b.id, { steps: [{ tool: "run_cli", arguments: { application: "claude", task: "Report the fixture state." } }], reply: "Delegated check complete." });
  try {
    expect((await api("POST", `/api/bots/${b.id}/messages`, { text: "Run the fixture check.", threadId: lane.threadId })).status).toBe(202);
    const state = async () => (await api("GET", "/api/bots")).body.bots.find((row: any) => row.id === b.id);
    const task = async (id: string) => (await state()).tasks.find((row: any) => row.threadId === id);
    await expect.poll(async () => (await task(lane.threadId)).activity, { timeout: 15_000 }).toBe("waiting-on-you");
    expect((await task(b.threadId)).busy).toBe(false);
    const card = (await cards(lane.threadId)).find(message => message.card?.requestId && !message.card.answered).card;
    if (action === "stop") {
      expect((await api("POST", `/api/bots/${b.id}/interrupt`, { threadId: lane.threadId })).status).toBe(200);
    } else {
      expect((await api("POST", `/api/threads/${lane.threadId}/respond`, { requestId: card.requestId, behavior: "allow" })).status).toBe(200);
      await expect.poll(async () => (await cards(lane.threadId)).some(message => message.text === "Delegated check complete."), { timeout: 15_000 }).toBe(true);
    }
    await expect.poll(async () => (await task(lane.threadId)).busy).toBe(false);
    expect((await task(b.threadId)).busy).toBe(false);
    expect((await cards(b.threadId)).some(message => message.card?.requestId === card.requestId)).toBe(false);
  } finally { tasks.setPlan(b.id, undefined); await tasks.close(); }
}, 60_000);

it("keeps activity, shared memory and policy changes admin-only", async () => {
  const b = await bot("Trust authority");
  expect((await api("GET", `/api/bots/${b.id}/activity`)).status).toBe(200);
  expect((await api("GET", `/api/bots/${b.id}/activity`, undefined, member)).status).toBe(403);
  expect((await api("GET", "/api/account-memory", undefined, member)).status).toBe(403);
  expect((await api("POST", "/api/account-memory", { kind: "term", name: "Denied", detail: "not admin" }, member)).status).toBe(403);
  expect((await api("PATCH", "/api/account-memory/fixture", { detail: "not admin" }, member)).status).toBe(403);
  expect((await api("DELETE", "/api/account-memory/fixture", undefined, member)).status).toBe(403);
  for (const patch of [{ outbound: { policy: "allow" } }, { connectorScopes: null }]) {
    expect((await api("PATCH", `/api/bots/${b.id}`, patch, member)).status).toBe(403);
  }
  expect((await api("PATCH", `/api/bots/${b.id}`, { fallback: [{ instanceId: "claude", model: " " }] })).status).toBe(400);
});

it("applies an account-shared fact at Ask with an Undo only an admin may use, and still refuses restricted memory", async () => {
  const b = await bot("Team facts");
  const token = await mint(b.id, b.threadId, "agents");
  const propose = (detail: string) => api("POST", "/api/internal/team-memory",
    { fromBotId: b.id, fromThreadId: b.threadId, kind: "person", name: "Alex", detail }, token);
  const remembered = async () => (await api("GET", "/api/account-memory")).body.entries
    .filter((entry: any) => entry.name === "Alex" && entry.status === "accepted").map((entry: any) => entry.detail);
  const first = await propose("original");
  expect(first.status, JSON.stringify(first.body)).toBe(201);
  expect(first.body).toMatchObject({ status: "applied", state: "applied" });
  expect(await remembered()).toEqual(["original"]);
  expect((await cards(b.threadId)).find((row: any) => row.card?.requestId === first.body.requestId).card)
    .toMatchObject({ title: "Remembered for the account", answered: "allow", autoApplied: true, options: [] });
  const replacement = await propose("replacement");
  expect(replacement.body.state).toBe("applied");
  expect(await remembered()).toEqual(["replacement"]);
  expect((await api("POST", `/api/threads/${b.threadId}/undo`, { requestId: replacement.body.requestId }, member)).status).toBe(403);
  expect((await api("POST", `/api/threads/${b.threadId}/undo`, { requestId: replacement.body.requestId })).body).toMatchObject({ ok: true, undone: true });
  expect(await remembered()).toEqual(["original"]);
  await api("PATCH", `/api/bots/${b.id}`, { visibility: "admins" });
  expect((await propose("private")).status).toBe(403);
  const publicBot = await bot("Public room participant");
  await api("PATCH", `/api/bots/${b.id}`, { visibility: null });
  const room = await api("POST", "/api/groups", { name: "Restricted room", memberIds: [publicBot.id, b.id] });
  expect(room.status, JSON.stringify(room.body)).toBe(201);
  const roomThread = room.body.group.threadId;
  await api("PATCH", `/api/bots/${b.id}`, { visibility: "admins" });
  const roomToken = await mint(publicBot.id, roomThread, "agents");
  expect((await api("POST", "/api/internal/team-memory", { fromBotId: publicBot.id, fromThreadId: roomThread,
    kind: "term", name: "Private room term", detail: "cannot share with sibling bots" }, roomToken)).status).toBe(403);
  expect((await api("POST", "/api/account-memory", { kind: "term", name: "Human", detail: "approved by admin" })).status).toBe(201);
});

it("puts a bot's fact into every teammate's prompt at once, and Undo takes it back out", async () => {
  const b = await bot("Team context");
  const token = await mint(b.id, b.threadId, "agents");
  const name = "Payroll drive";
  const detail = "APPLIED_PLACE_7Q: the shared payroll folder";
  const proposed = await api("POST", "/api/internal/team-memory", { fromBotId: b.id, fromThreadId: b.threadId, kind: "place", name, detail }, token);
  expect(proposed.body).toMatchObject({ status: "applied", state: "applied" });
  expect(JSON.stringify((await api("GET", `/api/bots/${b.id}/system-prompt`)).body)).toContain(detail);
  expect((await api("POST", `/api/threads/${b.threadId}/undo`, { requestId: proposed.body.requestId })).body).toMatchObject({ ok: true, undone: true });
  expect(JSON.stringify((await api("GET", `/api/bots/${b.id}/system-prompt`)).body)).not.toContain(detail);
  expect((await api("GET", "/api/account-memory")).body.entries.some((entry: any) => entry.name === name)).toBe(false);
  expect((await cards(b.threadId)).find((row: any) => row.card?.requestId === proposed.body.requestId).card).toMatchObject({ undone: true });
  expect((await api("POST", `/api/threads/${b.threadId}/undo`, { requestId: proposed.body.requestId })).body).toMatchObject({ alreadyUndone: true });
});

it("rejects a retired backup-model list without changing the selected model", async () => {
  const b = await bot("No model backups");
  const mainModel = b.modelSelection;
  expect((await api("PATCH", `/api/bots/${b.id}`, { fallback: [{ instanceId: "pi-agent", model: "backup" }] })).status).toBe(400);
  expect((await api("GET", "/api/bots")).body.bots.find((row: any) => row.id === b.id).modelSelection).toEqual(mainModel);
});
