import { createServer } from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, it } from "vitest";
import { ChatMcpClient } from "../drivers/chat-mcp-tools.ts";
import { removeTempDir } from "../testing/cleanup.ts";

it("returns classified MCP errors without CLI secrets and never repeats a failed write", async () => {
  let closed = false, reads = 0, writes = 0;
  const home = mkdtempSync(join(tmpdir(), "aibot-office-errors-"));
  const server = createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += chunk;
    const { args } = JSON.parse(body);
    if (args[0] === "auth") return response.end(closed ? "cannot connect to WeLink PC" : "UID: owner\nUser Token: valid");
    if (args[1] === "send-to-user") writes++; else reads++;
    response.writeHead(429); response.end("API_KEY=PRIVATE_OFFICE_SECRET; retry later");
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const client = new ChatMcpClient({ command: process.execPath, args: ["--experimental-strip-types", resolve("server/native-office-mcp.ts"), "welink", "fixture", "owner", origin],
    env: { HOME: home, USERPROFILE: home, AI_BOT_DATA_DIR: join(home, ".aibot"), AI_BOT_OFFICE_CONFIRMED_CHAT: "1" } });
  try {
    const call = async (name: string, service: string, subcommand: string) => {
      const result = await client.call("tools/call", { name, arguments: { service, subcommand } }, new AbortController().signal, 15_000) as { isError?: boolean; content: Array<{ text: string }> };
      expect(result.isError).toBe(true);
      expect(JSON.stringify(result)).not.toContain("PRIVATE_OFFICE_SECRET");
      return JSON.parse(result.content[0]!.text).error;
    };
    expect(await call("WELINK_READ", "search", "person")).toMatchObject({ code: "rate_limited", httpStatus: 429, stage: "operation", retryable: true, requestId: expect.anything() });
    expect(reads).toBe(2);
    expect(await call("WELINK_WRITE", "im", "send-to-user")).toMatchObject({ code: "rate_limited", retryable: false, outcome: "unknown" });
    expect(writes).toBe(1);
    closed = true;
    expect(await call("WELINK_READ", "search", "person")).toMatchObject({ code: "client_closed", stage: "account_check" });
    expect(reads).toBe(2);
    expect(await call("WELINK_READ", "search", "send")).toMatchObject({ code: "permission_denied", stage: "validation" });
    expect(writes).toBe(1);
  } finally {
    await client.close();
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    await removeTempDir(home);
  }
}, 45_000);

it("keeps Desktop gateway preflight diagnostics intact through the actual MCP subprocess", async () => {
  const home = mkdtempSync(join(tmpdir(), "aibot-weclaw-errors-"));
  let writes = 0;
  const server = createServer(async (request, response) => {
    if (request.url === "/v1/health") { response.setHeader("content-type", "application/json"); return response.end(JSON.stringify({ service: "unverified-fixture", userId: "owner", env: "pro", token: "PRIVATE_GATEWAY_SECRET" })); }
    if (request.url === "/weclaw") return response.end(JSON.stringify({ account: "owner", env: "pro" }));
    if (request.method === "POST") writes++;
    response.writeHead(404); response.end();
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const client = new ChatMcpClient({ command: process.execPath, args: ["--experimental-strip-types", resolve("server/native-office-mcp.ts"), "weclaw", "fixture", "owner", origin], env: { HOME: home, USERPROFILE: home, AI_BOT_TEST_OFFICE_ORIGIN: origin, WECLAW_BOUND_ENV: "pro", AI_BOT_OFFICE_CONFIRMED_CHAT: "1" } });
  const unconfirmed = new ChatMcpClient({ command: process.execPath, args: ["--experimental-strip-types", resolve("server/native-office-mcp.ts"), "weclaw", "fixture", "owner", origin], env: { HOME: home, USERPROFILE: home, AI_BOT_TEST_OFFICE_ORIGIN: origin, WECLAW_BOUND_ENV: "pro", AI_BOT_OFFICE_CONFIRMED_CHAT: "" } });
  try {
    const result = await client.call("tools/call", { name: "WECLAW_SESSION_SEND", arguments: { sessionId: "ses_fixture", text: "Never dispatched" } }, new AbortController().signal, 15_000) as { isError: boolean; content: Array<{ text: string }> };
    expect(result.isError).toBe(true);
    expect(JSON.parse(result.content[0]!.text).error).toMatchObject({ reason: "gateway-unverified", outcome: "not_started", retryable: false });
    expect(result.content[0]!.text).toContain("No office write was started");
    expect(JSON.stringify(result)).not.toContain("PRIVATE_GATEWAY_SECRET");
    for (const name of ["WECLAW_SESSION_CREATE", "WECLAW_SESSION_SEND", "WECLAW_SESSION_STOP"]) {
      const refused = await unconfirmed.call("tools/call", { name, arguments: {} }, new AbortController().signal, 15_000) as { isError: boolean; content: Array<{ text: string }> };
      expect(refused.isError).toBe(true);
      expect(JSON.parse(refused.content[0]!.text).error).toMatchObject({ code: "permission_denied", stage: "validation", outcome: "not_started", retryable: false });
    }
    expect(writes).toBe(0);
  } finally {
    await client.close(); await unconfirmed.close(); server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve())); await removeTempDir(home);
  }
}, 45_000);
