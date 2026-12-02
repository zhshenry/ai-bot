import { describe, expect, it, vi } from "vitest";
import { availableTools, catalogProfileFromEnv } from "../drivers/agents-catalog.ts";
import { callTool, type ToolCallContext } from "../drivers/agents-call.ts";
import { PASS } from "./table.ts";
import { retiredPublishingRoutes } from "./retired-publishing.ts";

describe("retired app publishing", () => {
  it.each([
    "/api/published-apps", "/api/published-apps/delete", "/api/published-apps/framing",
    "/api/published-pages/abcdefghijklmnopqrstuvwxyz/unpublish",
    "/api/threads/t1/messages/m1/app/publish",
    "/api/internal/apps/publish", "/api/internal/pages/publish", "/api/internal/pages/unpublish",
  ])("rejects the legacy route %s without reading or uploading files", async (path) => {
    const json = vi.fn(), readBody = vi.fn(), res = {};
    await retiredPublishingRoutes({ path, method: "POST", res, json, readBody } as never);
    expect(json).toHaveBeenCalledWith(res, 410, expect.objectContaining({ code: "app_publishing_retired" }));
    expect(readBody).not.toHaveBeenCalled();
  });

  it.each([
    "/api/threads/t1/messages/m1/app",
    "/api/threads/t1/messages/m1/app/download",
    "/api/internal/apps/show", "/api/web-panels/framing",
  ])("leaves local preview and ordinary web routes available: %s", async (path) => {
    const json = vi.fn();
    expect(await retiredPublishingRoutes({ path, json } as never)).toBe(PASS);
    expect(json).not.toHaveBeenCalled();
  });

  it("offers local pages and widgets without any publishing provider", () => {
    const tools = JSON.stringify(availableTools(catalogProfileFromEnv({ AI_BOT_APP_HOSTING: "1", AI_BOT_CLOUD_HOME: "1" })));
    expect(tools).toContain("show_html");
    expect(tools).toContain("show_widget");
    for (const tool of ["publish_page", "unpublish_page", "publish_app", "check_app_hosting"]) expect(tools).not.toContain(tool);
  });

  it.each(["publish_page", "unpublish_page", "publish_app", "check_app_hosting"])("does not forward a saved %s tool call", async (name) => {
    const api = vi.fn(), apiResponse = vi.fn();
    const context = { botId: "b1", threadId: "t1", externalRuntime: false, sharedComputers: false, client: { api, apiResponse } } as unknown as ToolCallContext;
    expect(await callTool(name, {}, context)).toEqual({ text: "App publishing is not available.", isError: true });
    expect(api).not.toHaveBeenCalled();
    expect(apiResponse).not.toHaveBeenCalled();
  });
});
