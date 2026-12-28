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

test("Hermes controls name the existing gateway and native execution generation without claiming a completed task", () => {
  const value = connectorCapabilities({ directUser: true, bot: {}, servers: {}, nativeApps: [{ id: "hermes", name: "Hermes CLI" }] });
  const operations = value.connections[0].operations;
  expect(operations).toContainEqual(expect.objectContaining({ operation: "read-live-sessions", state: "verification-needed", reason: expect.stringContaining("existing") }));
  expect(operations).toContainEqual(expect.objectContaining({ operation: "control-active-turn", state: "confirmation-required", reason: expect.stringContaining("execution generation") }));
});
test("CLI controls report their runtime and confirmation conditions without granting Desktop or denied aliases", () => {
  const input = { directUser: false, servers: {}, nativeApps: ["codex", "claude", "codex-desktop"].map(id => ({ name: id, id })) };
  const [codex, claude, desktop] = connectorCapabilities({ ...input, bot: {} }).connections;
  for (const app of [codex, desktop]) expect(app.operations).toContainEqual(expect.objectContaining({ operation: "continue-session", reason: expect.stringContaining("model/effort") }));
  expect(codex.operations).toContainEqual(expect.objectContaining({ operation: "queue-message", state: "confirmation-required", tool: "codex_threads" }));
  expect(claude.operations).toContainEqual(expect.objectContaining({ operation: "stop-background-session", state: "confirmation-required", tool: "coding_threads" }));
  expect(desktop.operations.filter(row => ["create-session", "continue-session"].includes(row.operation)).map(row => row.tool)).toEqual(["run_cli", "run_cli"]);
  expect(desktop.operations.map(operation => operation.operation)).toEqual(["read-sessions", "create-session", "continue-session", "rename-session", "read-live-sessions"]);
  expect(desktop.operations.at(-1)).toMatchObject({ state: "verification-needed", reason: expect.stringContaining("overview") });
  const blocked = connectorCapabilities({ ...input, bot: { toolScope: { deny: ["native:codex_threads"] } } });
  expect(blocked.connections[0].operations).toContainEqual(expect.objectContaining({ operation: "control-active-turn", state: "bot-denied" }));
  expect(blocked.connections[2].operations).toContainEqual(expect.objectContaining({ operation: "read-live-sessions", state: "bot-denied" }));
  for (const application of ["codex", "codex-desktop", "codeai-desktop"]) {
    const request = { application, action: "rename", threadId: "fixture-1", title: "New title" };
    expect(parseCliControl(request)).toEqual(request);
    expect(parseCliControl({ ...request, title: "  " })).toBeNull();
    expect(parseCliControl({ ...request, threadId: "../wrong" })).toBeNull();
  }
  expect(parseCliControl({ application: "claude", action: "stop", jobId: "--all", jobKey: "a".repeat(64) })).toBeNull();
  expect(parseCliControl({ application: "codex", action: "interrupt", threadId: "fixture" })).toBeNull();
});

test("Grok and its compatibility source advertise confirmed controls without granting them to Desktop", () => {
  const input = { directUser: false, servers: {}, nativeApps: ["grok", "cursor", "cursor-desktop"].map(id => ({ id, name: id })) };
  const result = connectorCapabilities({ ...input, bot: {} }).connections;
  for (const item of result.slice(0, 2)) expect(item.operations).toContainEqual(expect.objectContaining({ operation: "rename-delete-session", state: "confirmation-required", tool: "coding_threads" }));
  expect(result[2].operations.map(operation => operation.operation)).toEqual(["read-sessions", "create-session", "continue-session"]);
  expect(connectorCapabilities({ ...input, bot: { toolScope: { deny: ["native:coding_session_control"] } } }).connections[0].operations)
    .toContainEqual(expect.objectContaining({ operation: "control-active-turn", state: "bot-denied" }));
});

test("read-only session access stays visible without execution or control grants across coding agents", () => {
  const ids = ["codex", "claude", "grok", "cursor", "pi", "deepseek", "hermes"];
  const value = connectorCapabilities({ directUser: true, servers: {}, nativeApps: ids.map(id => ({ id, name: id })),
    bot: { toolScope: { deny: ["native:run_cli", "native:coding_session_control"] } } });
  expect(value.connections.map(connection => connection.connection)).toEqual(ids);
  for (const connection of value.connections) {
    expect(connection.operations).toContainEqual(expect.objectContaining({ operation: "read-sessions", state: "available" }));
    expect(connection.operations).toContainEqual(expect.objectContaining({ operation: "create-session", state: "bot-denied" }));
    expect(connection.operations.filter(operation => operation.operation.startsWith("read-")).every(operation => operation.state !== "bot-denied")).toBe(true);
    expect(connection.operations.filter(operation => operation.operation.startsWith("control-")).every(operation => operation.state === "bot-denied")).toBe(true);
  }
});

test("Codex active-list is read-only and does not require choosing a thread first", () => {
  expect(parseCliControl({ application: "codex", action: "active_list" })).toEqual({ application: "codex", action: "active_list" });
});

test("WorkBuddy local history reports session tools without claiming check-in", () => {
  const value = connectorCapabilities({ directUser: true, bot: {}, servers: { "workbuddy-desktop": { command: "node", args: ["harness-mcp-proxy.js", "workbuddy", "00000000-0000-4000-8000-000000000001"] } } });
  const tools = value.connections[0].operations.map(row => row.tool);
  expect(tools).toEqual(expect.arrayContaining(["DESKTOP_SESSION_LIST", "DESKTOP_SESSION_READ"]));
  expect(tools).not.toContain("APP_CHECKIN_STATUS");
});

test.each(["trae-cn-desktop", "qoder-cn-desktop"])("%s separates check-in, dormant chat and denied history", id => {
  const servers = { [id]: { command: "node", args: ["harness-mcp-proxy.js", "desktop", "00000000-0000-4000-8000-000000000001", id] } };
  const operations = (history: boolean, toolScope?: unknown) => connectorCapabilities({ servers, directUser: true, bot: { toolScope }, desktopState: () => ({ history, live: false, onDemand: history, checkin: true }) }).connections[0].operations;
  expect(operations(false)).toContainEqual(expect.objectContaining({ operation: "checkin-status", state: "available" }));
  expect(operations(false)).toContainEqual(expect.objectContaining({ operation: "list-sessions", state: "authorization-needed" }));
  expect(operations(true)).toContainEqual(expect.objectContaining({ operation: "list-sessions", state: "available" }));
  expect(operations(true, { deny: ["mcp:" + id + ":DESKTOP_SESSION_READ"] })).toContainEqual(expect.objectContaining({ operation: "read-sessions", state: "bot-denied" }));
});
