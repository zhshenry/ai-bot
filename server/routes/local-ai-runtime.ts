import { z } from "zod";
import type { ManagedRuntimes } from "../managed-runtime.ts";
import { releaseVersion, runtimeKinds } from "../managed-runtime-release.ts";
import { fromPairedDevice, isLoopbackHost, isProxied, ownerOrAdmin } from "../request-auth.ts";
import { PASS, type RouteHandler } from "./table.ts";

const application = z.enum(runtimeKinds);
const confirmed = z.literal(true);
const status = z.object({ application }).strict();
const change = z.discriminatedUnion("action", [
  status.extend({ action:z.literal("prepare") }),
  status.extend({ action:z.literal("install"), confirmed, token:z.string().min(1).max(64) }),
  status.extend({ action:z.literal("remove"), confirmed, version:releaseVersion }),
  status.extend({ application:z.literal("codex"), action:z.literal("automatic"), confirmed, version:releaseVersion, enabled:z.boolean() }),
]);
type Runtime = Pick<ManagedRuntimes, "status" | "prepare" | "install" | "remove" | "autoUpdate">;

export function createLocalAiRuntimeRoutes(host: Runtime, updated: () => void): RouteHandler {
  return async ({path, method, req, res, auth, json, readBody, url}) => {
    if (path !== "/api/local-ai/runtime") return PASS;
    res.setHeader("Cache-Control", "no-store");
    if (!ownerOrAdmin(auth) || fromPairedDevice(req, auth) || isProxied(req) || !isLoopbackHost(req.headers.host))
      return json(res, 403, {error:"Local owner access required."});
    if (method !== "GET" && method !== "POST") return json(res, 405, {error:"Method not allowed."});
    const parsed = method === "GET" ? status.extend({ action:z.literal("status").default("status") }).safeParse(Object.fromEntries(url.searchParams)) : change.safeParse(await readBody(req, 2048));
    if (!parsed.success) return json(res, 400, {error:"Invalid runtime request."});
    const input = parsed.data;
    const key = input.application;
    const cancel = new AbortController();
    res.once("close", () => cancel.abort());
    try {
      if (input.action !== "status") {
        switch (input.action) {
          case "prepare": return json(res, 200, await host.prepare(key, cancel.signal));
          case "install": await host.install(key, input.token, cancel.signal); break;
          case "remove": await host.remove(key, input.version); break;
          case "automatic": await host.autoUpdate(input.version, input.enabled); break;
        }
        updated();
      }
      return json(res, 200, host.status(key));
    } catch {
      if (!cancel.signal.aborted) return json(res, 409, {error:"Unable to verify or change this runtime."});
    }
  };
}
