import type { ServerResponse } from "node:http";
import { expect, it, vi } from "vitest";

import { retiredBotApiDoor, retiredBotApiRoutes } from "./retired-bot-api.ts";
import { PASS } from "./table.ts";

it.each([
  "/api/bots/bot-1/bot-api", "/api/bots/bot-1/bot-api/new-key", "/api/bots/bot-1/bot-api/acts-as-owner",
])("rejects retired management path %s before reading any body", async (path) => {
  const json = vi.fn(), readBody = vi.fn(), res = {};
  await retiredBotApiRoutes({ path, res, json, readBody } as never);
  expect(json).toHaveBeenCalledWith(res, 410, expect.objectContaining({ code: "bot_api_retired" }));
  expect(readBody).not.toHaveBeenCalled();
});

it.each([
  "/api/bots/bot-1", "/api/bots/bot-1/messages", "/api/bots/bot-1/bot-api-other", "/api/webhooks",
])("does not intercept ordinary app path %s", async (path) => {
  const json = vi.fn();
  expect(await retiredBotApiRoutes({ path, json } as never)).toBe(PASS);
  expect(json).not.toHaveBeenCalled();
});

it.each(["GET", "POST", "OPTIONS"])("rejects public %s calls without using a key or reading the body", async (method) => {
  const writeHead = vi.fn(), end = vi.fn();
  const res = { writeHead, end } as unknown as ServerResponse;
  const req = { method, get headers() { throw new Error("Do not inspect old credentials"); } };
  expect(await retiredBotApiDoor(req as never, res, new URL("http://localhost/hooks/api/bots/bot-1/messages?thread=old"))).toBe(true);
  expect(writeHead).toHaveBeenCalledWith(410, expect.objectContaining({ "cache-control": "no-store" }));
  expect(JSON.parse(end.mock.calls[0]![0])).toMatchObject({ code: "bot_api_retired" });
});

it.each(["/health", "/hooks/wh_example/secret", "/hooks/api/bots/bot-1/messages-extra"])("leaves independent ingress path %s alone", async (path) => {
  const writeHead = vi.fn();
  expect(await retiredBotApiDoor({} as never, { writeHead } as never, new URL(path, "http://localhost"))).toBe(false);
  expect(writeHead).not.toHaveBeenCalled();
});
