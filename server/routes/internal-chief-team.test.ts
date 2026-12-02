import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";

import { json, readBody } from "../harness/http.ts";
import type { RequestAuth } from "../request-auth.ts";
import type { BotRecord } from "../store.ts";
import type { LibraryTeamRoles } from "../team-library.ts";
import { createInternalChiefTeamRoutes } from "./internal-chief-team.ts";
import { dispatchRoutes } from "./table.ts";

const servers: Server[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise((done) => server.close(done))));
});

const bot = (id: string, extra: Partial<BotRecord> = {}): BotRecord => ({
  id, threadId: `${id}-thread`, name: id, title: "", description: "", soul: "", notifications: true, color: "blue", unread: false,
  createdAt: 1, resumeCursors: {}, modelSelection: { instanceId: "claude", model: "sonnet" }, ...extra,
});

const TEAMS: LibraryTeamRoles[] = [{ name: "Inbox Follow-up", summary: "Recover quiet sales threads.", roles: [{ name: "Scout", title: "Researcher" }] }];

async function serve(caller: BotRecord, library: () => Promise<LibraryTeamRoles[]>, team: { teams?: string[]; bots?: BotRecord[] } = {}) {
  const state = { caller: caller as BotRecord | null, active: true };
  const routes = [createInternalChiefTeamRoutes({
    bot: () => state.caller,
    requireActive: () => { if (!state.active) throw Object.assign(new Error("the internal turn capability has expired"), { status: 401 }); },
    teams: () => team.teams ?? [""],
    bots: () => team.bots ?? [caller],
    instances: async () => [{ instanceId: "claude", driverKind: "claudeAgent", displayName: "Claude", snapshot: { state: "available" },
      models: { default: "sonnet", options: [] }, capabilities: { effortLevels: ["low", "high"] } }],
    library,
  })];
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const auth = { kind: "loopback", scopes: ["admin"] } as unknown as RequestAuth;
    try {
      if (!await dispatchRoutes(routes, { req, res, url, path: url.pathname, method: req.method ?? "GET", auth, json, readBody })) json(res, 404, { from: "next routes" });
    } catch (error) {
      json(res, (error as { status?: number }).status ?? 500, { error: (error as Error).message });
    }
  });
  servers.push(server);
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const get = async (path: string) => {
    const response = await fetch(`${base}${path}`);
    return { status: response.status, body: await response.json() as Record<string, unknown> };
  };
  return { state, get };
}

describe("active bot team library access", () => {
  it.each([false, true])("gives an active bot read-only library access with chief flag %s", async chiefOfStaff => {
    const library = vi.fn(async () => TEAMS);
    const { get } = await serve(bot("reader", { chiefOfStaff }), library);
    expect(await get("/api/internal/team-library")).toEqual({ status: 200, body: { teams: TEAMS } });
    expect(library).toHaveBeenCalledOnce();
    expect(await get("/api/internal/team-setup-catalog")).toEqual({ status: 403,
      body: { error: "Team setup is managed by the person. Use list_bots for existing groups." } });
  });

  it("refuses hidden and missing bots before loading the library", async () => {
    const library = vi.fn(async () => TEAMS);
    const { get, state } = await serve(bot("hidden", { hidden: true }), library);
    expect((await get("/api/internal/team-library")).status).toBe(403);
    state.caller = null;
    expect((await get("/api/internal/team-library")).status).toBe(403);
    expect(library).not.toHaveBeenCalled();
  });

  it("says plainly when the library cannot be reached", async () => {
    const { get } = await serve(bot("reader"), async () => { throw new Error("GitHub returned HTTP 503"); });
    expect(await get("/api/internal/team-library")).toEqual({ status: 502,
      body: { error: "The team library can't be reached right now. Build the team from what the person asked." } });
  });

  it("rechecks capability expiry and hidden or deleted callers after loading", async () => {
    for (const changed of ["expired", "hidden", "deleted"] as const) {
      let loaded: ((teams: LibraryTeamRoles[]) => void) | undefined;
      const { get, state } = await serve(bot("reader"), () => new Promise(resolve => { loaded = resolve; }));
      const pending = get("/api/internal/team-library");
      await vi.waitFor(() => expect(loaded).toBeDefined());
      if (changed === "expired") state.active = false;
      else state.caller = changed === "hidden" ? bot("reader", { hidden: true }) : null;
      loaded!(TEAMS);
      expect((await pending).status).toBe(changed === "expired" ? 401 : 403);
    }
  });

  it("leaves unrelated routes to the next handler", async () => {
    const { get } = await serve(bot("reader"), async () => TEAMS);
    expect(await get("/api/internal/team-setup-requests")).toEqual({ status: 404, body: { from: "next routes" } });
  });
});
