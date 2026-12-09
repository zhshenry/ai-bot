import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { listenForFetch } from "./http-listen.ts";

const servers: Server[] = [];
const fixture = () => {
  const server = createServer((_request, response) => response.end("fixture"));
  servers.push(server);
  return server;
};
afterEach(async () => {
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    if (server.listening) await new Promise<void>(resolve => server.close(() => resolve()));
  }
  vi.restoreAllMocks();
});

describe("fetch-compatible fixture ports", () => {
  it.each([5060, 5061])("serves a real fetch when an unconstrained OS allocation would choose restricted port %s", async blocked => {
    const server = fixture(), listen = server.listen;
    vi.spyOn(server, "listen").mockImplementation((...args: unknown[]) =>
      Reflect.apply(listen, server, args[0] === 0 ? [blocked, ...args.slice(1)] : args));
    await listenForFetch(server);
    const address = server.address() as AddressInfo;
    expect(await (await fetch(`http://127.0.0.1:${address.port}`)).text()).toBe("fixture");
  });

  it("binds another port after a real collision without closing the existing listener", async () => {
    const occupied = fixture(); await listenForFetch(occupied);
    const port = (occupied.address() as AddressInfo).port;
    const server = fixture(), listen = server.listen; let first = true;
    vi.spyOn(server, "listen").mockImplementation((...args: unknown[]) => {
      const parameters = first ? [port, ...args.slice(1)] : args; first = false;
      return Reflect.apply(listen, server, parameters);
    });
    await listenForFetch(server);
    expect((server.address() as AddressInfo).port).not.toBe(port);
    expect(occupied.listening).toBe(true);
    expect(server.listenerCount("error")).toBe(0);
  });

  it("chooses another port when Windows denies a reserved binding", async () => {
    const server = fixture(), listen = server.listen; let first = true;
    vi.spyOn(server, "listen").mockImplementation((...args: unknown[]) => {
      if (!first) return Reflect.apply(listen, server, args);
      first = false; queueMicrotask(() => server.emit("error", Object.assign(new Error("reserved binding"), {code: "EACCES"})));
      return server;
    });
    await listenForFetch(server);
    expect(server.listening).toBe(true);
    expect(server.listenerCount("error")).toBe(0);
  });

  it("propagates errors unrelated to port allocation and removes its listeners", async () => {
    const server = fixture();
    const listening = server.listeners("listening");
    const listen = vi.spyOn(server, "listen").mockImplementation(() => {
      queueMicrotask(() => server.emit("error", Object.assign(new Error("fixture failure"), {code: "EINVAL"})));
      return server;
    });
    await expect(listenForFetch(server)).rejects.toThrow("fixture failure");
    expect(listen).toHaveBeenCalledTimes(1);
    expect(server.listenerCount("error")).toBe(0);
    expect(server.listeners("listening")).toEqual(listening);
  });
});
