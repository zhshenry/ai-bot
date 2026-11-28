import type { IncomingMessage } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { desktopServerHeaders } from "../electron/desktop-server-auth.cjs";
import { resolveRequestAuth } from "./request-auth.ts";
import { SessionRegistry } from "./sessions.ts";

it("the packaged native owner header authorizes current server mutations", () => {
  const directory = mkdtempSync(join(tmpdir(), "ai-bot-owner-header-"));
  try {
    const token = "a".repeat(43);
    const headers = desktopServerHeaders({ host: "127.0.0.1:8799" }, { packaged: true, token });
    const request = { method: "POST", headers: Object.fromEntries(Object.entries(headers).map(([key, value]) => [key.toLowerCase(), value])), socket: { remoteAddress: "127.0.0.1" } } as unknown as IncomingMessage;
    const options = { sessions: new SessionRegistry({ file: join(directory, "sessions.json") }), cookieName: "session", streamPath: "/api/events", url: new URL("http://127.0.0.1:8799/api/bots"), loopbackMutationToken: token };
    expect(resolveRequestAuth(request, options).auth?.kind).toBe("loopback");
    delete request.headers["x-ai-bot-desktop-owner"];
    request.headers["x-openmausbot-desktop-owner"] = token;
    expect(resolveRequestAuth(request, options).auth).toBeNull();
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
