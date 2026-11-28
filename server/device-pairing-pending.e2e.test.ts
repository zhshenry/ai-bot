import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchRestartableServer, type RestartableServer } from "./testing/restartable-server.ts";

let server: RestartableServer;
beforeAll(async () => { server = await launchRestartableServer(); }, 60_000);
afterAll(async () => { await server?.close(); });
describe("device pairing in development", () => {
  it("refuses new codes and exchanges while preserving reads of existing sessions", async () => {
    const before = await fetch(server.url + "/api/auth/sessions").then((response) => response.json());
    for (const path of ["/api/auth/pairing", "/api/auth/pair", "/api/pair"]) {
      const response = await fetch(server.url + path, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
      expect(response.status, path).toBe(503);
      expect(await response.json()).toMatchObject({ code: "pairing_in_development" });
    }
    const after = await fetch(server.url + "/api/auth/sessions").then((response) => response.json());
    expect(after).toEqual(before);
    expect(await fetch(server.url + "/api/auth/pairing").then((response) => response.json())).toMatchObject({ pairings: [] });
  });
});
