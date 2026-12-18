import { createServer, type Server } from "node:http";
import { existsSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";

import type { BotLibrary } from "../../shared/bot-library.ts";
import type { BotLibraryRows } from "../bot-library.ts";
import { ATTACHMENTS_DIR } from "../attachments.ts";
import { insertMessage, readMessage } from "../message-db.ts";
import type { Message } from "../store.ts";
import { json, readBody } from "../harness/http.ts";
import type { PublishedPageRecord } from "../pages/store.ts";
import { requiredScope, type RequestAuth } from "../request-auth.ts";
import { createBotLibraryRoutes } from "./bot-library.ts";
import { dispatchRoutes } from "./table.ts";

const servers: Server[] = [];
afterEach(async () => { await Promise.all(servers.splice(0).map((server) => new Promise((done) => server.close(done)))); });

const ADA = { kind: "session", scopes: ["client"], session: { id: "s1", email: "ada@acme.test" } } as unknown as RequestAuth;
const BOT = { id: "scout", threadId: "open", tasks: [{ threadId: "open" }, { threadId: "archived", archivedAt: 5 }, { threadId: "rui-private" }] };
const PAGE: PublishedPageRecord = { pageId: "aaaaaaaaaaaaaaaaaaaa", url: "https://aaaaaaaaaaaaaaaaaaaa.mausbot.page/", title: "Menu", botId: "scout", source: "/w/menu",
  cards: [{ threadId: "rui-private", messageId: "p1" }], createdAt: 1, updatedAt: 1 };

async function fixture(seen: { bot: boolean; hidden: readonly string[] }, auth = ADA, kept = new Set<string>()) {
  const asked: string[][] = [];
  const rows: BotLibraryRows = {
    apps: (threadIds) => {
      asked.push([...threadIds]);
      return threadIds.map((threadId, index) => ({ threadId, messageId: `app-${threadId}`, at: 10 - index, title: `App in ${threadId}` }));
    },
    fileReplies: () => [],
  };
  const routes = [createBotLibraryRoutes({
    bot: (id) => (id === BOT.id ? BOT : null),
    visibleFor: (viewer) => {
      expect(viewer).toBe(auth);
      return { bot: () => seen.bot, thread: (threadId: string) => !seen.hidden.includes(threadId) };
    },
    pages: () => [PAGE],
    keptAttachments: () => kept,
    rows,
  })];
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    void dispatchRoutes(routes, { req, res, url, path: url.pathname, method: req.method ?? "GET", auth, json, readBody })
      .then((answered) => { if (!answered) json(res, 404, { error: "not routed" }); });
  });
  servers.push(server);
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = async (method: string, path: string, body?: unknown) => {
    const response = await fetch(`${base}${path}`, { method, ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}) });
    return { status: response.status, body: await response.json() as BotLibrary & { error?: string } };
  };
  return { call, asked };
}

describe("deleting a library attachment copy", () => {
  const route = "/api/bots/scout/library/delete-attachment";
  const owner: RequestAuth = { kind: "loopback", scopes: ["admin"] };
  const seen = { bot: true, hidden: [] };
  function share() {
    mkdirSync(ATTACHMENTS_DIR, { recursive: true });
    const name = randomUUID() + ".csv", path = join(ATTACHMENTS_DIR, name);
    const source = join(ATTACHMENTS_DIR, randomUUID() + ".csv");
    writeFileSync(source, "original");
    writeFileSync(path, "copy");
    const message = { id: randomUUID(), at: 2, parentId: null, role: "bot", kind: "text", text: `[original](${source})`,
      attachments: [{ path, kind: "file", name: "report.csv", mime: "text/csv", source }] } as Message;
    insertMessage("open", message);
    return { name, source, message, request: { threadId: "open", messageId: message.id, path } };
  }

  it("deletes the exact attachment, never the source, link or conversation", async () => {
    const { call } = await fixture(seen, owner);
    const { request, source } = share();
    const before = readMessage("open", request.messageId);
    expect(requiredScope("POST", route)).toBe("admin");
    expect((await call("POST", route, { ...request, path: source })).status).toBe(404);
    expect((await call("POST", route, { ...request, messageId: "wrong" })).status).toBe(404);
    expect((await call("POST", route, request)).status).toBe(200);
    expect(existsSync(request.path)).toBe(false);
    expect(existsSync(source)).toBe(true);
    expect(readMessage("open", request.messageId)).toEqual(before);
  });

  it("protects hidden, other-bot, in-use and reused attachments and denies clients", async () => {
    const { request, name, message } = share();
    expect((await (await fixture(seen)).call("POST", route, request)).status).toBe(403);
    expect((await (await fixture({ bot: true, hidden: ["open"] }, owner)).call("POST", route, request)).status).toBe(404);
    const { call } = await fixture(seen, owner);
    insertMessage("other-bot", { ...message, id: "other" });
    expect((await call("POST", route, { ...request, threadId: "other-bot", messageId: "other" })).status).toBe(404);
    expect((await call("POST", route, request)).status).toBe(409);
    expect(existsSync(request.path)).toBe(true);
    const second = share();
    const guarded = await fixture(seen, owner, new Set([name, second.name]));
    expect((await guarded.call("POST", route, second.request)).status).toBe(409);
    expect(existsSync(second.request.path)).toBe(true);
  });

  it("refuses user uploads and even a stored file entry outside the private attachments directory", async () => {
    const { call } = await fixture(seen, owner);
    const { request, message } = share();
    insertMessage("open", { ...message, id: "upload", role: "user" });
    expect((await call("POST", route, { ...request, messageId: "upload" })).status).toBe(404);
    const path = join(ATTACHMENTS_DIR, "..", randomUUID() + ".csv");
    writeFileSync(path, "original");
    insertMessage("open", { ...message, id: "outside", attachments: [{ kind: "file", name: "report.csv", mime: "text/csv", path }] });
    expect((await call("POST", route, { ...request, messageId: "outside", path })).status).toBe(404);
    expect(existsSync(path)).toBe(true);
    expect(existsSync(request.path)).toBe(true);
  });
});

describe("GET /api/bots/:id/library", () => {
  it("is open to a client session, as the conversations' messages are", () => {
    expect(requiredScope("GET", "/api/bots/scout/library")).toBe("client");
    expect(requiredScope("POST", "/api/bots/scout/library")).toBe("admin");
  });

  it("lists what the bot made in all of its conversations, the archived one included", async () => {
    const { call, asked } = await fixture({ bot: true, hidden: [] });
    const answer = await call("GET", "/api/bots/scout/library");
    expect(answer.status).toBe(200);
    expect(asked).toEqual([["open", "archived", "rui-private"]]);
    expect(answer.body.apps.map((app) => app.threadId)).toEqual(["open", "archived", "rui-private"]);
    expect(answer.body.pages.map((page) => page.title)).toEqual(["Menu"]);
  });

  it("never names anything from a conversation this viewer cannot read", async () => {
    const { call, asked } = await fixture({ bot: true, hidden: ["rui-private"] });
    const answer = await call("GET", "/api/bots/scout/library");
    expect(asked).toEqual([["open", "archived"]]);
    expect(answer.body).toEqual({ pages: [], apps: [
      { threadId: "open", messageId: "app-open", at: 10, title: "App in open" },
      { threadId: "archived", messageId: "app-archived", at: 9, title: "App in archived" },
    ], files: [] });
  });

  it("answers a bot the viewer cannot see, or one that does not exist, as not found, and leaves other paths alone", async () => {
    const hidden = await fixture({ bot: false, hidden: [] });
    expect(await hidden.call("GET", "/api/bots/scout/library")).toEqual({ status: 404, body: { error: "no such bot" } });
    expect(hidden.asked).toEqual([]);
    const shown = await fixture({ bot: true, hidden: [] });
    expect((await shown.call("GET", "/api/bots/nobody/library")).status).toBe(404);
    expect(await shown.call("POST", "/api/bots/scout/library")).toEqual({ status: 404, body: { error: "not routed" } });
    expect(await shown.call("GET", "/api/bots/scout/library/extra")).toEqual({ status: 404, body: { error: "not routed" } });
  });
});
