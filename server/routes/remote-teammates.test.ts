import { expect, it, vi } from "vitest";
import { retiredRemoteTeammateRoutes } from "./remote-teammates.ts";
import { PASS } from "./table.ts";

it.each(["GET", "POST", "DELETE", "PUT"])("retires remote teammate %s requests before reading their body", async (method) => {
  for (const path of ["/api/remote-teammates", "/api/remote-teammates/00000000-0000-4000-8000-000000000001", "/api/remote-teammates/00000000-0000-4000-8000-000000000001/check"]) {
    const json = vi.fn(), readBody = vi.fn(), res = {};
    await retiredRemoteTeammateRoutes({ path, method, json, readBody, res } as never);
    expect(json).toHaveBeenCalledWith(res, 410, expect.objectContaining({ code: "remote_teammates_retired" }));
    expect(readBody).not.toHaveBeenCalled();
  }
});

it.each(["/api/bots", "/api/internal/bots", "/api/internal/coordinate-bots", "/api/remote-teammates-other"])("leaves ordinary app path %s alone", async (path) => {
  const json = vi.fn();
  expect(await retiredRemoteTeammateRoutes({ path, json } as never)).toBe(PASS);
  expect(json).not.toHaveBeenCalled();
});
