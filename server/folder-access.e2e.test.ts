import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { launchVerificationServer } from "../scripts/control-ai-bot.ts";
import { FolderAccessStore } from "./folder-access.ts";
import { hostFileRelay } from "./host-file-tools.ts";
import { hostFileAccessClient } from "./host-file-access-client.ts";
import { liveCardKind } from "../shared/live-approval.ts";

it("parks a folder request, approves it only on its own controls, resumes work, then revokes the live file grant", async () => {
  const scratch = mkdtempSync(join(tmpdir(), "ai-bot-folder-e2e-")), external = join(scratch, "reports");
  const requests: string[] = [];
  const model = createServer(async (req, res) => {
    if (req.method !== "POST") { res.writeHead(200, { "content-type": "application/json" }); res.end('{"data":[]}'); return; }
    let raw = ""; for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw), text = JSON.stringify(body.messages); requests.push(text);
    const tool = body.tools?.find((item: any) => item.function?.name.endsWith("request_folder_access"));
    const ask = tool && text.includes("FOLDER_ACCESS_TASK") && !body.messages.some((message: any) => message.role === "tool");
    const base = { id: "folder-fixture-response", object: "chat.completion.chunk", created: 1, model: body.model };
    const delta = ask ? { role: "assistant", tool_calls: [{ index: 0, id: "fixture_folder_request", type: "function", function: { name: tool.function.name, arguments: JSON.stringify({ path: external, reason: "Read the report" }) } }] }
      : { role: "assistant", content: "Fixture folder task finished." };
    res.writeHead(200, { "content-type": "text/event-stream" });
    res.end([{ ...base, choices: [{ index: 0, delta, finish_reason: null }] }, { ...base, choices: [{ index: 0, delta: {}, finish_reason: ask ? "tool_calls" : "stop" }], usage: { prompt_tokens: 10, completion_tokens: 4, total_tokens: 14 } }]
      .map(chunk => "data: " + JSON.stringify(chunk) + "\n\n").join("") + "data: [DONE]\n\n");
  });
  await new Promise<void>(resolve => model.listen(0, "127.0.0.1", resolve));
  const capabilityKey = "folder-access-fixture-capability";
  const fixture = await launchVerificationServer({ AI_BOT_TEST_INTERNAL_CAPABILITY_KEY: capabilityKey });
  const url = fixture.info.url;
  const api = async (method: string, path: string, body?: unknown, token?: string) => {
    const response = await fetch(url + path, { method, headers: { origin: url, "content-type": "application/json", ...(path === "/api/testing/internal-capability" ? { "x-ai-bot-test-capability": capabilityKey } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, body: await response.json() as any };
  };
  try {
    mkdirSync(external, { recursive: true }); writeFileSync(join(external, "report.txt"), "fixture sales report");
    const address = model.address(); if (!address || typeof address === "string") throw new Error("Fixture model unavailable");
    const setup = await api("POST", "/api/instances/pi-agent", { instanceId: "pi-agent", key: "fixture-connection-key", displayName: "Folder fixture Pi", protocol: "openai-completions", url: `http://127.0.0.1:${address.port}/v1`, models: ["folder-model"] });
    expect(setup.status, JSON.stringify(setup.body)).toBe(200);
    const created = await api("POST", "/api/bots", { name: "Folder fixture" });
    expect(created.status).toBe(201);
    const bot = created.body.bot as { id: string; threadId: string };
    await api("PATCH", `/api/bots/${bot.id}`, { approvalMode: "full", modelSelection: { instanceId: "pi-agent", model: "folder-model" } });
    expect((await api("POST", `/api/bots/${bot.id}/messages`, { threadId: bot.threadId, text: `FOLDER_ACCESS_TASK: Read the reports in ${external}`, sendId: "folder-access-e2e-00001" })).status).toBe(202);
    const cards = async () => (await api("GET", `/api/threads/${bot.threadId}/messages`)).body.messages as any[];
    let shown: any;
    await expect.poll(async () => { shown = (await cards()).find(message => message.card?.folderAccess); return Boolean(shown); }, { timeout: 20_000 }).toBe(true);
    const requestId = shown.card.requestId;
    const displayedPath = shown.card.folderAccess.path;
    expect(displayedPath).toBe(realpathSync.native(external));
    expect(shown.card.folderAccess.access).toBe("read"); expect(liveCardKind(shown.card)).toBe("review");
    const permissions = new FolderAccessStore(fixture.info.dataDir, fixture.info.dataDir);
    expect(permissions.list(bot.id)).toEqual([]);
    expect((await api("POST", `/api/threads/${bot.threadId}/respond`, { requestId, behavior: "allow" })).status).toBe(403);
    expect(permissions.list(bot.id)).toEqual([]);
    await expect.poll(async () => (await api("GET", "/api/bots")).body.bots.every((one: { busy?: boolean }) => !one.busy), { timeout: 20_000 }).toBe(true);
    const endpoint = `/api/bots/${bot.id}/folder-access/${requestId}?threadId=${encodeURIComponent(bot.threadId)}`;
    expect((await api("POST", endpoint, { behavior: "allow", path: scratch })).status).toBe(409);
    expect(permissions.list(bot.id)).toEqual([]);
    const approved = await api("POST", endpoint, { behavior: "allow", path: displayedPath });
    expect(approved.status, JSON.stringify(approved.body)).toBe(200);
    expect(permissions.list(bot.id)).toMatchObject([{ path: displayedPath, access: "read" }]);
    await expect.poll(() => requests.some(text => text.includes("Folder access approved for this bot only")), { timeout: 20_000 }).toBe(true);
    await expect.poll(async () => (await api("GET", "/api/bots")).body.bots.every((one: { busy?: boolean }) => !one.busy), { timeout: 20_000 }).toBe(true);
    const agent = await api("POST", "/api/testing/internal-capability", { botId: bot.id, threadId: bot.threadId, kind: "agents" });
    expect(agent.status).toBe(201);
    expect((await api("POST", "/api/internal/folder-access/check", { path: external, write: false }, agent.body.token)).status).toBe(403);
    const computer = await api("POST", "/api/testing/internal-capability", { botId: bot.id, threadId: bot.threadId, kind: "computer" });
    expect(computer.status).toBe(201);
    expect((await api("POST", "/api/internal/folder-access/check?self=another-bot", { path: external, write: false }, computer.body.token)).status).toBe(403);
    const access = hostFileAccessClient(url + "/api/internal/computer-control", computer.body.token);
    expect(await access.workspace()).toBe(join(fixture.info.dataDir, "workspaces", bot.id));
    await expect(access.check(join(scratch, "unapproved.txt"), false)).rejects.toThrow("outside");
    const relay = hostFileRelay(fixture.info.dataDir, [fixture.info.dataDir], access);
    expect(JSON.stringify(await relay({ name: "read_file", arguments: { path: join(external, "report.txt") } }))).toContain("fixture sales report");
    expect((await relay({ name: "write_file", arguments: { path: join(external, "new.txt"), content: "no" } }))!.isError).toBe(true);
    await expect(permissions.assert("other-bot", join(external, "report.txt"), false)).rejects.toThrow("outside");
    await expect.poll(async () => (await api("GET", "/api/bots")).body.bots.every((one: { busy?: boolean }) => !one.busy), { timeout: 20_000 }).toBe(true);
    const [grant] = permissions.list(bot.id);
    expect((await api("DELETE", `/api/bots/${bot.id}/folder-access/${grant!.id}`)).status).toBe(200);
    expect((await relay({ name: "read_file", arguments: { path: join(external, "report.txt") } }))!.isError).toBe(true);
    expect((await api("POST", endpoint, { behavior: "allow", path: displayedPath })).status).toBe(200);
    expect(permissions.list(bot.id)).toEqual([]);
  } finally { await fixture.close(); model.closeAllConnections(); await new Promise<void>(resolve => model.close(() => resolve())); rmSync(scratch, { recursive: true, force: true }); }
}, 90_000);
