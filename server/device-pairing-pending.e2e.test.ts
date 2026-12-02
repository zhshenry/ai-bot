import { afterAll, beforeAll, expect, it } from "vitest";
import { launchRestartableServer, type RestartableServer } from "./testing/restartable-server.ts";

let server: RestartableServer;
beforeAll(async () => { server = await launchRestartableServer(); }, 60_000);
afterAll(async () => { await server?.close(); });

it("keeps local CLI pairing scoped and refuses remote exchanges and session use", async () => {
  const api = async (method: string, path: string, body?: unknown, extra: Record<string, string> = {}) => {
    const response = await fetch(server.url + path, { method, headers: { "content-type": "application/json", ...extra }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, body: await response.json() as any };
  };
  const minted = await api("POST", "/api/auth/pairing", { scopes: ["client"], label: "Owned local terminal" });
  expect(minted.status).toBe(200);
  const input = { code: minted.body.code, label: "Owned local terminal" };
  expect((await api("POST", "/api/auth/pair", input, { "x-forwarded-for": "203.0.113.9" })).status).toBe(403);
  const exchanged = await api("POST", "/api/auth/pair", input);
  expect(exchanged.status).toBe(200);
  const headers = { authorization: `Bearer ${exchanged.body.token}` };
  expect((await api("GET", "/api/bots", undefined, headers)).status).toBe(200);
  expect((await api("GET", "/api/bots", undefined, { ...headers, "x-forwarded-for": "203.0.113.9" })).status).toBe(403);
  expect((await api("PUT", "/api/config", {}, headers)).status).toBe(403);
});
