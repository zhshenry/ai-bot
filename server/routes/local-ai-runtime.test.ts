import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import { expect, it, vi } from "vitest";
import { createLocalAiRuntimeRoutes } from "./local-ai-runtime.ts";
import type { RouteContext } from "./table.ts";

function setup() {
  const host = {
    status: vi.fn(() => ({ supported:true, external:false, busy:false, auto:false, version:undefined })),
    prepare: vi.fn(async () => ({ token:randomUUID(), version:"1.0.0", bytes:6, host:"github.com" })),
    install: vi.fn(async () => {}), remove: vi.fn(async () => {}), autoUpdate:vi.fn(async () => {}),
  };
  const updated = vi.fn();
  const handler = createLocalAiRuntimeRoutes(host, updated);
  async function send(body?: unknown, host = "localhost", kind = "codex") {
    const json = vi.fn();
    await handler({
      path: "/api/local-ai/runtime", method: body ? "POST" : "GET", url:new URL("http://localhost/api/local-ai/runtime?application=" + kind),
      req: { headers: {host}, socket: { remoteAddress: "127.0.0.1" } },
      auth: {kind:"loopback",trust:"owner"}, res:Object.assign(new EventEmitter(), {setHeader: vi.fn()}), json, readBody:async () => body,
    } as unknown as RouteContext);
    return json.mock.calls[0].slice(1);
  }
  return {host, updated, send};
}

it("keeps status local and refuses non-owner, desktop and caller-supplied sources", async () => {
  const {host,send} = setup();
  expect((await send())[0]).toBe(200);
  expect((await send(undefined, "localhost", "codex-desktop"))[0]).toBe(400);
  expect((await send({application:"codex", action:"prepare"}, "remote.example"))[0]).toBe(403);
  expect((await send({application:"codex", action:"prepare", url:"https://other.invalid"}))[0]).toBe(400);
  expect(host.prepare).not.toHaveBeenCalled();
  expect(host.install).not.toHaveBeenCalled();
});

it("requires confirmation and returns only sanitized errors for failed installs", async () => {
  const {host,updated,send} = setup();
  const request = {application:"codex", action:"install",token:"preview"};
  expect((await send({application:"codex",action:"prepare"}))[0]).toBe(200);
  expect((await send(request))[0]).toBe(400);
  expect(host.install).not.toHaveBeenCalled();
  host.install.mockRejectedValueOnce(new Error("private path"));
  const failed = await send({...request, confirmed:true});
  expect(failed[0]).toBe(409);
  expect(JSON.stringify(failed)).not.toContain("private path");
  expect(updated).not.toHaveBeenCalled();
  expect((await send({...request, confirmed:true}))[0]).toBe(200);
  expect(updated).toHaveBeenCalledOnce();
  expect((await send({application:"codex",action:"automatic",version:"1.0.0",enabled:true,confirmed:true}))[0]).toBe(200);
  expect((await send({application:"pi",action:"automatic",version:"1.0.0",enabled:true,confirmed:true}))[0]).toBe(400);
  expect((await send({application:"codex",action:"remove",version:"1.0.0",confirmed:true}))[0]).toBe(200);
  expect(host.remove).toHaveBeenCalledWith("codex","1.0.0");
});
