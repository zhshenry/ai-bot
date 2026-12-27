import { afterEach, expect, it } from "vitest";
import { connectorCapabilities } from "./connector-capabilities.ts";
import { activeConnector, switchConnector, type ActiveConnector } from "./connector-packages/runtime.ts";
import { HOSTED_MCP_ENDPOINTS } from "../shared/hosted-mcp.ts";
import type { ConnectorId } from "../shared/connector-packages.ts";

const saved = new Map<ConnectorId, ActiveConnector | null | undefined>();
function install(id: ConnectorId, tools: string[] | null) {
  if (!saved.has(id)) saved.set(id, activeConnector(id));
  switchConnector(id, tools && { instance: "installed", config: {} as ActiveConnector["config"], tools });
}
afterEach(() => {
  for (const [id, prior] of saved) switchConnector(id, prior);
  saved.clear();
});

function operations(id: string, directUser = true, deny: string[] = []) {
  const server = { command: "node", args: ["native-office-mcp.js", id] };
  return connectorCapabilities({ servers: { [id]: server }, bot: { toolScope: { deny } }, directUser }).connections[0].operations;
}

it("describes all ten WeClaw tools with the installed package, original permission and session limits", () => {
  install("weclaw", ["discover"]);
  const limited = operations("weclaw");
  expect(limited).toHaveLength(10);
  expect(limited.filter(x => x.state !== "connection-disabled").map(x => x.tool)).toEqual(["WECLAW_AGENT_MODELS"]);
  install("weclaw", ["discover", "session"]);
  const full = operations("weclaw");
  expect(full.filter(x => x.state === "confirmation-required").map(x => x.tool).sort()).toEqual(
    ["WECLAW_AGENT_TASK", "WECLAW_SESSION_CREATE", "WECLAW_SESSION_SEND", "WECLAW_SESSION_STOP"]);
  expect(full.find(x => x.tool === "WECLAW_SESSION_CREATE")?.reason).toMatch(/optional/i);
  expect(full.find(x => x.tool === "WECLAW_TASK_STATUS")?.reason).toMatch(/trace/i);
  expect(full.map(x => x.tool)).toEqual(expect.arrayContaining(["WECLAW_SESSION_LIST", "WECLAW_SESSION_READ", "WECLAW_TRANSCRIPT", "WECLAW_MEETING_CONTENT"]));
  expect(operations("weclaw", true, ["mcp:weclaw:WECLAW_SESSION_SEND"]).find(x => x.tool === "WECLAW_SESSION_SEND")?.state).toBe("bot-denied");
  install("weclaw", null);
  expect(operations("weclaw").every(x => x.state === "connection-disabled")).toBe(true);
});

it("separates WeLink read, write and send and keeps the direct Tencent Meeting confirmation", () => {
  install("welink", ["read", "send"]);
  expect(operations("welink")).toEqual(expect.arrayContaining([
    expect.objectContaining({ tool: "WELINK_READ", state: "available" }),
    expect.objectContaining({ tool: "WELINK_WRITE", state: "connection-disabled" }),
    expect.objectContaining({ tool: "WELINK_MAIL_SEND_MESSAGE", state: "confirmation-required" }),
  ]));
  install("tmeet", ["read"]);
  expect(operations("tmeet")[1].state).toBe("connection-disabled");
  install("tmeet", ["read", "write"]);
  expect(operations("tmeet", false)[1].state).toBe("mode-unavailable");
  expect(operations("tmeet")[1].state).toBe("confirmation-required");
});

it("reports the four mail read tools independently of SMTP and respects per-tool denial", () => {
  install("email", ["read"]);
  const result = connectorCapabilities({ directUser: true, bot: { toolScope: { deny: ["mcp:email:EMAIL_SEARCH_MESSAGES"] } },
    servers: { email: { command: "node", args: ["harness-mcp-proxy.js", "email"] } } });
  const rows = result.connections[0].operations;
  expect(rows).toHaveLength(5);
  expect(rows.find(r => r.tool === "EMAIL_SEARCH_MESSAGES")?.state).toBe("bot-denied");
  expect(rows.find(r => r.tool === "EMAIL_SEND_MESSAGE")?.state).toBe("connection-disabled");
  expect(rows.filter(r => r.state === "available")).toHaveLength(3);
});

it.each(Object.entries(HOSTED_MCP_ENDPOINTS))("keeps managed %s distinct from lookalike and disabled registrations", (id, url) => {
  const managed = { connectorId: id, url, type: "http" };
  function catalog() {
    return connectorCapabilities({ directUser: true, bot: {}, servers: {
      managed, custom: { type: "http", url }, query: { ...managed, url: url + "?x=1" }, unrelated: { ...managed, type: "sse" },
    } }).connections;
  }
  install(id as ConnectorId, ["read"]);
  const [row, ...others] = catalog();
  expect(row.family).toBe(id);
  expect(others.every(r => r.family === "mcp")).toBe(true);
  if (["didi", "amap-ride", "mcd", "luckin"].includes(id)) {
    expect(row.operations.find(r => r.operation === "transaction")?.state).toBe("connection-disabled");
    install(id as ConnectorId, ["read", "write"]);
    expect(catalog()[0].operations.find(r => r.operation === "transaction")?.state).toBe("confirmation-required");
  }
  if (id === "amap") expect(row.operations.map(r => r.operation)).toEqual(["query"]);
  install(id as ConnectorId, null);
  expect(catalog()[0].operations.every(r => r.state === "connection-disabled")).toBe(true);
});

it("keeps limited GitHub discovery and scopes ride quotes separately from changes", () => {
  const states = (connectorId: keyof typeof HOSTED_MCP_ENDPOINTS, ...allow: string[]) =>
    connectorCapabilities({ directUser: true, servers: { app: { connectorId, type: "http", url: HOSTED_MCP_ENDPOINTS[connectorId] } },
      bot: { toolScope: { allow: allow.map(tool => "mcp:app:" + tool) } } }).connections[0].operations.map(row => row.state);
  install("github", ["get_me"]);
  expect(states("github", "get_me")).toEqual(["verification-needed"]);
  expect(states("github", "list_issues")).toEqual(["bot-denied"]);
  install("github", ["get_me", "read", "write"]);
  expect(states("github", "search_repositories")).toEqual(["bot-denied"]);
  expect(states("github", "list_my_repositories")).toEqual(["bot-denied"]);
  expect(states("github", "get_me")).toEqual(["verification-needed"]);
  install("didi", ["read", "write"]);
  expect(states("didi", "taxi_estimate")).toEqual(["verification-needed", "bot-denied"]);
  expect(states("didi", "taxi_create_order")).toEqual(["bot-denied", "confirmation-required"]);
  for (const id of ["mcd", "luckin"] as const) {
    install(id, ["read"]);
    expect(states(id, "*")).toEqual(["connection-disabled", "connection-disabled"]);
    install(id, ["read", "write"]);
    expect(states(id, "*")).toEqual(["confirmation-required", "confirmation-required"]);
  }
});
