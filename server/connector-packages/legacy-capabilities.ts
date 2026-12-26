import { createHash } from "node:crypto";
import {
  canonicalJson,
  sharedBrowserProfileKey,
  type CapabilityDeclaration,
  type CapabilityOperation,
  type ConfirmationPolicy,
} from "../../shared/app-capabilities.ts";
import type { ConnectorId } from "../../shared/connector-packages.ts";

function sha256Hex(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

/** Per-capability authorization digest; excludes display text/icons/non-security bugfixes. */
export function capabilityPolicyDigest(cap: CapabilityDeclaration): string {
  return sha256Hex(canonicalJson({
    id: cap.id,
    operation: cap.operation,
    confirmation: cap.confirmation,
    tools: [...(cap.tools ?? [])].sort(),
    endpoints: [...(cap.endpoints ?? [])].sort(),
    actions: [...(cap.actions ?? [])].sort(),
    parameterScope: cap.parameterScope ?? "",
    resourceScope: cap.resourceScope ?? "",
  }));
}

/** Connector-level shared policy digest; changes trigger re-review across the connector. */
export function connectorPolicyDigest(
  source: "public" | "enterprise",
  origins: readonly string[],
  accountScope = "personal",
  serviceUrl = "",
): string {
  return sha256Hex(canonicalJson({
    source,
    origins: [...new Set(origins)].sort(),
    accountScope,
    serviceUrl,
  }));
}

export function sharedBrowserProfileKeyForAccount(connectorId: string, accountIdentity: string): string {
  const hash = sha256Hex(`${connectorId}\0${accountIdentity}`).slice(0, 12);
  return sharedBrowserProfileKey(connectorId, `u-${hash}`);
}

const BUILTIN_LEGACY_CAPABILITIES: Partial<Record<ConnectorId, readonly CapabilityDeclaration[]>> = {
  "workbuddy-desktop": [
    { id: "workbuddy.checkin", name: "每日签到", description: "查询并领取 WorkBuddy 每日签到奖励", operation: "write", confirmation: "inherit", tools: ["APP_CHECKIN_STATUS", "APP_CHECKIN_CLAIM"] },
    { id: "workbuddy.session.read", name: "查看桌面会话", description: "读取 WorkBuddy 桌面端已有会话列表与消息上下文", operation: "read", confirmation: "inherit", tools: ["discover", "session.read"], runtimeDependencies: ["desktop-running"] },
    { id: "workbuddy.session.control", name: "控制桌面会话", description: "向 WorkBuddy 桌面端会话发送消息或发起编程任务", operation: "write", confirmation: "required", tools: ["session.control"], runtimeDependencies: ["desktop-running"] },
  ],
  "trae-cn-desktop": [
    { id: "trae.checkin", name: "每日签到", description: "查询并领取 TRAE CN 每日签到奖励", operation: "write", confirmation: "inherit", tools: ["APP_CHECKIN_STATUS", "APP_CHECKIN_CLAIM"] },
    { id: "trae.session.read", name: "查看桌面会话", description: "读取 TRAE CN 桌面端已有会话", operation: "read", confirmation: "inherit", tools: ["discover", "session.read"], runtimeDependencies: ["desktop-running"] },
    { id: "trae.session.control", name: "控制桌面会话", description: "在 TRAE CN 桌面端执行会话操作", operation: "write", confirmation: "required", tools: ["session.control"], runtimeDependencies: ["desktop-running"] },
  ],
  "qoder-cn-desktop": [
    { id: "qoder.checkin", name: "每日签到", description: "查询并领取 Qoder CN 每日签到奖励", operation: "write", confirmation: "inherit", tools: ["APP_CHECKIN_STATUS", "APP_CHECKIN_CLAIM"] },
    { id: "qoder.session.read", name: "查看桌面会话", description: "读取 Qoder CN 桌面端已有会话", operation: "read", confirmation: "inherit", tools: ["discover", "session.read"], runtimeDependencies: ["desktop-running"] },
    { id: "qoder.session.control", name: "控制桌面会话", description: "在 Qoder CN 桌面端执行会话操作", operation: "write", confirmation: "required", tools: ["session.control"], runtimeDependencies: ["desktop-running"] },
  ],
  welink: [
    { id: "welink.read", name: "查询企业办公数据", description: "查询 WeLink 邮件、消息、联系人与日程", operation: "read", confirmation: "inherit", tools: ["read"] },
    { id: "welink.write", name: "写入企业办公数据", description: "创建日程、会议或草稿", operation: "write", confirmation: "required", tools: ["write"] },
    { id: "welink.send", name: "发送消息与邮件", description: "通过 WeLink 向联系人或群组发送消息或邮件", operation: "outbound", confirmation: "required", tools: ["send"] },
  ],
  codehub: [
    { id: "codehub.read", name: "查询代码仓与合并请求", description: "只读检视 CodeHub 仓库与合并请求", operation: "read", confirmation: "inherit", tools: ["read"] },
  ],
  github: [
    { id: "github.read", name: "查询仓库与身份", description: "读取 GitHub 账号信息、代码仓库、Issue 与 PR", operation: "read", confirmation: "inherit", tools: ["get_me", "search_repositories", "read"] },
    { id: "github.write", name: "修改仓库与协作对象", description: "创建或更新 Issue、PR 与评论", operation: "write", confirmation: "required", tools: ["write"] },
  ],
  email: [
    { id: "mail.read", name: "查询邮件", description: "搜索与阅读邮箱中的历史邮件", operation: "read", confirmation: "inherit", tools: ["read"] },
    { id: "mail.send", name: "发送邮件", description: "向指定收件人发送电子邮件", operation: "outbound", confirmation: "required", tools: ["send"] },
  ],
  tmeet: [
    { id: "meeting.read", name: "查询会议", description: "查看腾讯会议列表与会议详情", operation: "read", confirmation: "inherit", tools: ["read"] },
    { id: "meeting.write", name: "创建与管理会议", description: "预定或修改腾讯会议", operation: "write", confirmation: "required", tools: ["write"] },
  ],
  codex: [
    { id: "task.create", name: "执行编程任务", description: "通过 Codex CLI 启动或继续编程任务", operation: "write", confirmation: "inherit", tools: ["session"] },
    { id: "session.read", name: "查看会话", description: "列出并读取 Codex CLI 历史会话", operation: "read", confirmation: "inherit", tools: ["discover"] },
  ],
  "codex-desktop": [
    { id: "task.create", name: "执行编程任务", description: "通过 Codex Desktop 执行编程任务", operation: "write", confirmation: "inherit", tools: ["session"], runtimeDependencies: ["desktop-running"] },
    { id: "session.read", name: "查看会话", description: "读取 Codex Desktop 历史会话", operation: "read", confirmation: "inherit", tools: ["discover"], runtimeDependencies: ["desktop-running"] },
  ],
};

const TRANSACTION_CONNECTORS = new Set<string>(["didi", "amap-ride", "mcd", "luckin"]);

function inferToolPolicy(connectorId: string, tool: string): { operation: CapabilityOperation; confirmation: ConfirmationPolicy } {
  if (TRANSACTION_CONNECTORS.has(connectorId) && tool !== "read") {
    return { operation: "transaction", confirmation: "always" };
  }
  if (tool === "read" || tool === "discover" || tool === "get_me" || tool === "search_repositories" || tool === "receive") {
    return { operation: "read", confirmation: "inherit" };
  }
  if (tool === "send" || tool === "reply") {
    return { operation: "outbound", confirmation: "required" };
  }
  return { operation: "write", confirmation: "inherit" };
}

/** Resolves capabilities for legacy native connectors via host table with deterministic fallback derivation. */
export function resolveLegacyConnectorCapabilities(
  connectorId: string,
  manifestTools: readonly string[] = [],
): CapabilityDeclaration[] {
  const mapped = BUILTIN_LEGACY_CAPABILITIES[connectorId as ConnectorId];
  if (mapped) return mapped.map(cap => ({ ...cap }));
  const tools = manifestTools.length ? manifestTools : ["read"];
  return tools.map(tool => {
    const { operation, confirmation } = inferToolPolicy(connectorId, tool);
    return {
      id: `${connectorId}.${tool}`,
      name: tool,
      description: `Legacy connector capability (${connectorId}:${tool})`,
      operation,
      confirmation,
      tools: [tool],
    };
  });
}

export interface McpToolSpec {
  name: string;
  description: string;
  inputSchema?: Record<string, unknown>;
}

export interface LegacyDynamicMcpConfig {
  url: string;
  tools: ReadonlyArray<McpToolSpec>;
}

export interface LegacyDynamicWebConfig {
  url: string;
  account: string;
  query: string;
  fields?: Record<string, string>;
  submit?: string;
  success?: string;
}

/**
 * Derives capabilities strictly from an installed V3 dynamic package's actual declared config.
 * Legacy write grants can therefore never unlock capabilities added in a newer version.
 */
export function deriveLegacyDynamicCapabilities(
  pkg:
    | { type: "mcp"; config: LegacyDynamicMcpConfig; capabilities?: readonly CapabilityDeclaration[] }
    | { type: "web"; config: LegacyDynamicWebConfig; capabilities?: readonly CapabilityDeclaration[] }
    | { type: "skill"; capabilities?: readonly CapabilityDeclaration[] },
): CapabilityDeclaration[] {
  if (pkg.capabilities && pkg.capabilities.length > 0) {
    return pkg.capabilities.map(cap => ({ ...cap }));
  }
  if (pkg.type === "skill") return [];
  if (pkg.type === "mcp") {
    return pkg.config.tools.map(tool => ({
      id: `mcp.${tool.name}`,
      name: tool.name,
      description: tool.description,
      operation: "read",
      confirmation: "inherit",
      tools: [tool.name],
    }));
  }
  const caps: CapabilityDeclaration[] = [
    {
      id: "web.read",
      name: "查询页面信息",
      description: `读取 ${pkg.config.url} 的已授权页面状态与查询结果`,
      operation: "read",
      confirmation: "inherit",
      endpoints: [pkg.config.url],
      actions: ["status", "query"],
    },
  ];
  if (pkg.config.fields && pkg.config.submit && pkg.config.success) {
    caps.push(
      {
        id: "web.fill",
        name: "填写表单字段",
        description: `在 ${pkg.config.url} 填写已声明的表单字段`,
        operation: "write",
        confirmation: "inherit",
        endpoints: [pkg.config.url],
        actions: ["fill"],
        parameterScope: Object.keys(pkg.config.fields).sort().join(","),
      },
      {
        id: "web.submit",
        name: "提交表单",
        description: `在 ${pkg.config.url} 提交表单并核验回执`,
        operation: "outbound",
        confirmation: "always",
        endpoints: [pkg.config.url],
        actions: ["submit"],
        parameterScope: Object.keys(pkg.config.fields).sort().join(","),
      },
    );
  }
  return caps;
}

export type WebAction = "status" | "query" | "fill" | "submit";
const WEB_ACTION_ORDER: readonly WebAction[] = ["status", "query", "fill", "submit"];

/** Returns only MCP tools backed by currently authorized capabilities. */
export function authorizedMcpTools(
  pkg: { type: "mcp"; config: LegacyDynamicMcpConfig; capabilities?: readonly CapabilityDeclaration[] },
  authorizedCapabilityIds: ReadonlySet<string>,
): McpToolSpec[] {
  const allowedTools = new Set<string>();
  for (const cap of deriveLegacyDynamicCapabilities(pkg)) {
    if (!authorizedCapabilityIds.has(cap.id)) continue;
    for (const tool of cap.tools ?? []) allowedTools.add(tool);
  }
  return pkg.config.tools.filter(tool => allowedTools.has(tool.name));
}

/** Returns exact Web actions permitted by currently authorized capabilities without collapsing write actions. */
export function authorizedWebActions(
  pkg: { type: "web"; config: LegacyDynamicWebConfig; capabilities?: readonly CapabilityDeclaration[] },
  authorizedCapabilityIds: ReadonlySet<string>,
): WebAction[] {
  const hasForm = Boolean(pkg.config.fields && pkg.config.submit && pkg.config.success);
  const allowed = new Set<WebAction>();
  for (const cap of deriveLegacyDynamicCapabilities(pkg)) {
    if (!authorizedCapabilityIds.has(cap.id)) continue;
    if (cap.actions && cap.actions.length > 0) {
      for (const action of cap.actions) {
        if (action === "status" || action === "query") allowed.add(action);
        else if ((action === "fill" || action === "submit") && cap.operation !== "read" && hasForm) allowed.add(action);
      }
      continue;
    }
    if (cap.operation === "read") {
      allowed.add("status");
      allowed.add("query");
    } else if (cap.operation === "write" && hasForm) {
      allowed.add("fill");
    } else if ((cap.operation === "outbound" || cap.operation === "transaction") && hasForm) {
      allowed.add("submit");
    }
  }
  return WEB_ACTION_ORDER.filter(action => allowed.has(action));
}
