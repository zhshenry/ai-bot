import { expect, test } from "vitest";
import { connectorCapabilities } from "./connector-capabilities.ts";
import { parseCliControl } from "./native-cli-control.ts";

test("background WorkBuddy explains its deterministic grant restriction and browser files remain unavailable", () => {
  const value = connectorCapabilities({ directUser: false, bot: { computer: "browser" }, servers: { workbuddy: { command: "node", args: ["harness-mcp-proxy.js", "workbuddy", "00000000-0000-4000-8000-000000000001"] } } });
  expect(value.connections[0].operations).toContainEqual(expect.objectContaining({ operation: "claim-checkin", state: "authorization-needed" })); expect(value.files.state).toBe("mode-unavailable");
});
test("Bot scope and model support override app descriptions without returning credentials or paths", () => {
  const servers = { github: { url: "https://api.githubcopilot.com/mcp/", headers: { Authorization: "private-token" } }, other: { url: "https://private.example.test/secret" } };
  const value = connectorCapabilities({ directUser: true, servers, modelTools: false, bot: { mcpServers: ["github"] } });
  expect(value.connections).toHaveLength(1); expect(value.connections[0].operations[0].state).toBe("model-tools-unavailable"); expect(JSON.stringify(value)).not.toMatch(/private-token|private.example/);
});
test("office write confirmation is preserved, while generic MCP configuration is not reported as business-ready", () => {
  const value = connectorCapabilities({ directUser: false, bot: {}, servers: { welink: { command: "node", args: ["native-office-mcp.js", "welink"] }, custom: { command: "fixture", args: [] } } });
  expect(value.connections[0].operations).toContainEqual(expect.objectContaining({ tool: "WELINK_WRITE", state: "confirmation-required" })); expect(value.connections[1].operations[0].state).toBe("verification-needed");
});
test("CLI controls report their runtime and confirmation conditions without granting Desktop or denied aliases", () => {
  const input = { directUser: false, servers: {}, nativeApps: ["codex", "claude", "codex-desktop"].map(id => ({ name: id, id })) };
  const [codex, claude, desktop] = connectorCapabilities({ ...input, bot: {} }).connections;
  expect(codex.operations).toContainEqual(expect.objectContaining({ operation: "queue-message", state: "confirmation-required", tool: "codex_threads" }));
  expect(claude.operations).toContainEqual(expect.objectContaining({ operation: "stop-background-session", state: "confirmation-required", tool: "coding_threads" }));
  expect(desktop.operations.map(operation => operation.operation)).toEqual(["create-session", "continue-session"]);
  const blocked = connectorCapabilities({ ...input, bot: { toolScope: { deny: ["native:codex_threads"] } } });
  expect(blocked.connections[0].operations).toContainEqual(expect.objectContaining({ operation: "control-active-turn", state: "bot-denied" }));
  expect(parseCliControl({ application: "claude", action: "stop", jobId: "--all", jobKey: "a".repeat(64) })).toBeNull();
  expect(parseCliControl({ application: "codex", action: "interrupt", threadId: "fixture" })).toBeNull();
});
