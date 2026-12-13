import { Server } from "node:http";
import { once } from "node:events";
import { WebSocket, WebSocketServer } from "ws";
import { afterEach, expect, it, vi } from "vitest";
import { startFakeCodeAI } from "./fake-codeai.ts";

afterEach(() => vi.restoreAllMocks());

it("recovers a denied fixture port without leaking it through WebSocket errors and serves both transports", async () => {
  const listen = Server.prototype.listen, emit = WebSocketServer.prototype.emit;
  const forwarded: unknown[] = [];
  let first = true;
  vi.spyOn(WebSocketServer.prototype, "emit").mockImplementation(function (this: WebSocketServer, event: string | symbol, ...args: unknown[]) {
    if (event === "error") { forwarded.push(args[0]); return false; }
    return Reflect.apply(emit, this, [event, ...args]);
  });
  vi.spyOn(Server.prototype, "listen").mockImplementation(function (this: Server, ...args: unknown[]) {
    if (!first) return Reflect.apply(listen, this, args);
    first = false;
    queueMicrotask(() => this.emit("error", Object.assign(new Error("reserved binding"), { code: "EACCES" })));
    return this;
  });
  const fixture = await startFakeCodeAI();
  let socket: WebSocket | undefined;
  try {
    expect(forwarded).toEqual([]);
    expect(await (await fetch(fixture.origin + "/api/system/runtime")).json()).toMatchObject({ runtime: "electron" });
    socket = new WebSocket(fixture.origin.replace("http:", "ws:") + "/ws/chat?project=owned");
    const message = once(socket, "message");
    await once(socket, "open");
    expect(JSON.parse(String((await message)[0]))).toMatchObject({ event: "connection_ready" });
  } finally {
    socket?.terminate();
    await fixture.close();
  }
});
