import { z } from "zod";
import type { NativeOfficeConnections } from "../native-office/connections.ts";
import { fromPairedDevice, ownerOrAdmin } from "../request-auth.ts";
import { PASS, type RouteHandler } from "./table.ts";

export function nativeOfficeRoutes(connections: NativeOfficeConnections): RouteHandler {
  return async ({ path, method, auth, req, res, json, readBody }) => {
    if (!path.startsWith("/api/native-office/")) return PASS;
    if (!ownerOrAdmin(auth)) return json(res, 403, { error: "Only the owner or an administrator can manage office connections" });
    if (path === "/api/native-office/welink/mail-availability" && method === "GET") { res.setHeader("Cache-Control", "no-store"); return json(res, 200, connections.mailAvailability()); }
    const match = /^\/api\/native-office\/(welink|weclaw|tmeet)(?:\/(connect|login|check|cli|install|updates|upgrade|scan))?$/.exec(path); if (!match) return PASS;
    const id = match[1] as "welink" | "weclaw" | "tmeet";
    if (id === "tmeet" && fromPairedDevice(req, auth)) return json(res, 403, { error: "Local host required" });
    res.setHeader("Cache-Control", "no-store");
    try {
      if (method === "GET" && !match[2]) { await connections.discoverCli(id); void connections.check(id).catch(() => {}); return json(res, 200, connections.status(id)); }
      if (!connections.status(id).supported) return json(res, 409, { error: "Office connections require a personal Windows host" });
      if (method === "POST" && match[2] === "check") return json(res, 200, await connections.check(id, true));
      if (method === "POST" && id === "welink" && ["install", "updates", "upgrade", "scan", "cli"].includes(match[2]!) && fromPairedDevice(req, auth)) return json(res, 403, { error: "Local host required" });
      if (method === "POST" && (match[2] === "updates" || match[2] === "scan") && id === "welink") return json(res, 200, await connections.inspectCli(match[2] === "updates"));
      if (method === "POST" && match[2] === "upgrade" && id === "welink") {
        const body = z.object({ expected: z.string().min(1).max(64) }).strict().parse(await readBody(req));
        return json(res, 200, connections.installCli(body.expected));
      }
      if (method === "POST" && match[2] === "install" && id === "welink") return json(res, 200, connections.installCli());
      if (method === "POST" && match[2] === "cli" && id === "welink") {
        const body = z.object({ executable: z.string().trim().min(1).max(2048).optional() }).strict().parse(await readBody(req));
        return json(res, 200, await connections.selectCli(body.executable));
      }
      if (method === "POST" && match[2] === "login" && id === "welink") return json(res, 200, connections.authorize());
      if (id === "tmeet" && method === "DELETE" && match[2] === "login") {
        connections.tmeet.cancel(z.object({ id: z.string().uuid() }).strict().parse(await readBody(req)).id);
        return json(res, 200, connections.status(id));
      }
      if (method === "POST" && match[2] === "connect") {
        const body = z.object({ executable: z.string().trim().max(2048).optional() }).strict().parse(await readBody(req));
        const controller = new AbortController(); let loginId: string | undefined;
        const cancelLogin = () => { if (loginId) { if (id === "tmeet") connections.tmeet.cancel(loginId); else connections.cancel(loginId); } };
        const closed = () => { if (!res.writableEnded) { controller.abort(); cancelLogin(); } };
        res.once("close", closed);
        try {
          const next = await connections.connect(id, body.executable, controller.signal); loginId = next.login?.id;
          if (controller.signal.aborted) { cancelLogin(); return; }
          return json(res, 200, next);
        } finally { res.off("close", closed); }
      }
      if (method === "DELETE" && match[2] === "login" && id === "welink") { const body = z.object({ id: z.string().uuid() }).strict().parse(await readBody(req)); connections.cancel(body.id); }
      else if (method === "DELETE" && !match[2]) await connections.disconnect(id);
      else return PASS;
      return json(res, 200, connections.status(id));
    } catch { return json(res, 400, { error: "Check the installed component, login and existing MCP connection; do not repeat an uncertain write" }); }
  };
}
