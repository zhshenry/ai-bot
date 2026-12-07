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
    expect(await call("WELINK_READ", "mail", "list")).toMatchObject({ code: "rate_limited", httpStatus: 429, stage: "operation", retryable: true, requestId: expect.anything() });
    expect(reads).toBe(2);
    expect(await call("WELINK_WRITE", "im", "send-to-user")).toMatchObject({ code: "rate_limited", retryable: false, outcome: "unknown" });
    expect(writes).toBe(1);
    closed = true;
    expect(await call("WELINK_READ", "mail", "list")).toMatchObject({ code: "client_closed", stage: "account_check" });
    expect(reads).toBe(2);
    expect(await call("WELINK_READ", "mail", "send")).toMatchObject({ code: "permission_denied", stage: "validation" });
    expect(writes).toBe(1);
  } finally {
    await client.close();
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    await removeTempDir(home);
  }
}, 45_000);
