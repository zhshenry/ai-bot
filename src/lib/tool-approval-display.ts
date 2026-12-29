import type { OptionCardData } from "@/state/store";
import { DESKTOP_APPS } from "../../shared/desktop-apps";
import { NATIVE_APPS } from "../../shared/native-cli";
import { en, type LocaleKey } from "@/locales";
import { t, tFromServer } from "./i18n";
import { toolLabel } from "./tool-label";
import { toolSurfaceKind } from "../../shared/tool-surface";
import { RESERVED_MCP_NAMES } from "../../shared/mcp-name";

export function approvalTool(card: OptionCardData) {
  return card.tool === "tool" && card.title.startsWith("mcp__") ? card.title : card.tool;
}

type Source = "connector" | "device" | "browser" | "mcp" | "internal" | "other";
type Icon = "github" | "gmail" | "codex" | "file" | "computer" | "browser" | "terminal" | "link" | "tool";
interface Display {
  source: Source;
  icon: Icon;
  title: string;
  scope?: string;
  target?: [string, string];
  summarized?: boolean;
}

function parameters(detail: string): Record<string, unknown> | undefined {
  try {
    const value: unknown = JSON.parse(detail);
    if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
  } catch { return undefined; }
}

const fileActions = new Map<string, LocaleKey>([
  ["read_file", "approval.tool.readFile"], ["Read", "approval.tool.readFile"], ["list_files", "toolApproval.origin.listFiles"],
  ["inspect_files", "toolApproval.origin.inspect"], ["list_file_revisions", "toolApproval.origin.history"], ["make_folder", "toolApproval.origin.folder"],
  ["write_file", "approval.tool.writeFile"], ["Write", "approval.tool.writeFile"], ["Edit", "approval.tool.editFile"],
  ["trash_files", "approval.tool.deleteFile"], ["restore_file_revision", "approval.tool.restoreFile"],
]);

export function describeTool(tool: string, detail: string, checkinStatusApp?: OptionCardData["checkinStatusApp"]): Display {
  if (tool === "request_contact_info") return { source: "internal", title: t("contact.read"), icon: "tool", scope: t("toolApproval.once") };
  const parts = /^mcp__(.+?)__(.+)$/.exec(tool);
  const server = parts?.[1], operation = parts?.[2] ?? tool;
  const args = parameters(detail);
  const only = (...keys: string[]) => !!args && Object.keys(args).every(key => keys.includes(key));
  const label = toolLabel(tool);
  if (checkinStatusApp && operation === "APP_CHECKIN_STATUS" && only() && checkinStatusApp === (server === "workbuddy" ? "workbuddy-desktop" : server)) {
    const app = DESKTOP_APPS.find(item => item.id === checkinStatusApp)!.name;
    return { source: "connector", icon: "link", title: t("toolApproval.origin.checkinStatus", { app }), scope: t("toolApproval.origin.checkinRead") };
  }
  if (server === "github" && ["search_repositories", "get_me"].includes(operation)) {
    const search = operation === "search_repositories";
    const query = typeof args?.query === "string" ? args.query : "";
    const repo = /^repo:([\w.-]+\/[\w.-]+)$/.exec(query)?.[1];
    return { source: "connector", icon: "github", title: "GitHub · " + t(search ? "toolApproval.origin.searchRepos" : "toolApproval.origin.account"),
      target: search && query ? [t(repo ? "toolApproval.origin.repo" : "toolApproval.origin.query"), repo ?? query] : undefined,
      summarized: search ? !!query && only("query") : only() };
  }
  if ((server === "gmail" && ["send_email", "GMAIL_SEND_EMAIL", "send_message"].includes(operation)) || (server === "composio" && operation === "GMAIL_SEND_EMAIL")) {
    return { source: "connector", icon: "gmail", title: "Gmail · " + t("toolApproval.origin.send"), scope: t("toolApproval.origin.outgoing") };
  }
  if (server === "welink" && operation.startsWith("WELINK_")) {
    const action = operation === "WELINK_READ" ? t("toolApproval.origin.welinkRead") : operation === "WELINK_WRITE" ? t("toolApproval.origin.welinkWrite") : operation.replaceAll("_", " ");
    return { source: "connector", icon: "link", title: "WeLink · " + action };
  }
  if (server && !RESERVED_MCP_NAMES.has(server)) {
    return { source: "mcp", icon: "link", title: label };
  }
  if (tool === "run_cli" && typeof args?.application === "string" && typeof args.task === "string") {
    const app = NATIVE_APPS.find(item => item.instanceId === args.application || item.name === args.application);
    if (app) {
      const session = typeof args.threadId === "string" && args.threadId;
      const project = args.newConversation === true && typeof args.projectPath === "string" && args.projectPath;
      const action = session ? t(args.background === true ? "toolApproval.resumeBackground" : "composer.send.message")
        : project ? t(args.background === true ? "toolApproval.newBackground" : "toolApproval.newSession") : t("toolApproval.runTask");
      return { source: "connector", icon: app.driverKind === "codex" ? "codex" : "link", title: app.name + " · " + action,
        target: session ? [t("sessionControl.session"), session] : project ? [t("appTask.project"), project] : undefined };
    }
  }
  if ((!server || server === "agents" || server === "ogb") && ["codex_threads", "coding_threads", "coding_session_control"].includes(operation)) {
    const id = typeof args?.application === "string" ? args.application : operation === "codex_threads" ? "codex" : "";
    const app = NATIVE_APPS.find(item => item.instanceId === id || item.name === id);
    const codex = app?.driverKind === "codex";
    const appName = id === "codex" ? "Codex" : app?.name ?? DESKTOP_APPS.find(item => item.id === id)?.name;
    const action = args?.action;
    const title = action === "list" ? t("toolApproval.origin.list") : action === "read" ? t("toolApproval.origin.readSession")
      : action === "bind" ? t("toolApproval.origin.bind") : action === "unbind" ? t("toolApproval.origin.unbind")
      : action === "bindings" ? t("toolApproval.origin.bindings") : t("toolApproval.origin.session");
    const list = codex && action === "list" && only("action", "application");
    return { source: "connector", icon: codex ? "codex" : "link", title: (appName ?? t("toolApproval.origin.unknownSession")) + " · " + title,
      scope: action === "list" || action === "read" || action === "bindings" ? t("toolApproval.origin.readonly") : undefined, summarized: list,
      target: list ? [t("toolApproval.origin.target"), t("toolApproval.origin.recent")] : undefined };
  }
  if (server === "composio" || server === "email" || server === "aibot_connectors") {
    return { source: "connector", icon: "link", title: (server === "email" ? t("email.title") : operation.split("_")[0]) + " · " + label };
  }
  const name = operation.replace(/^computer__?/, "");
  const surface = toolSurfaceKind(tool);
  if (surface === "browser") {
    const navigate = ["browser_navigate", "agent_browser_navigate", "agent_browser_open"].includes(name);
    const url = navigate && typeof args?.url === "string" && args.url;
    return { source: "browser", icon: "browser", title: t("place.browser") + " · " + (navigate ? t("toolApproval.origin.openPage") : label),
      target: url ? [t("toolApproval.origin.page"), url] : undefined, summarized: !!url && only("url") };
  }
  const fileAction = fileActions.get(name);
  if (fileAction) {
    const read = ["read_file", "Read", "list_files", "inspect_files", "list_file_revisions"].includes(name);
    const path = read && typeof args?.path === "string" && args.path;
    return { source: "device", icon: "file", title: t("toolApproval.origin.filesName") + " · " + t(fileAction),
      scope: t(read ? "toolApproval.origin.readonly" : "toolApproval.origin.change"),
      target: path ? [t("toolApproval.origin.path"), path] : undefined, summarized: !!path && only("path") };
  }
  if (surface === "computer" || name === "list_windows" || name === "get_window_state") {
    const screen = name === "screenshot";
    return { source: "device", icon: "computer", title: t("toolApproval.origin.computer") + " · " + (screen ? t("toolApproval.origin.viewScreen") : toolLabel(name)),
      scope: screen ? t("toolApproval.origin.screen") : undefined, summarized: screen && only(),
      target: screen && only() ? [t("toolApproval.scope"), t("toolApproval.origin.scopeScreen")] : undefined };
  }
  if (["Bash", "shell", "run_cli"].includes(name)) {
    return { source: "other", icon: "terminal", title: t("toolApproval.origin.terminal") + " · " + t("approval.tool.runCommand"), scope: t("toolApproval.origin.execute") };
  }
  return { source: server ? "internal" : "other", icon: "tool", title: label };
}

export function approvalDisplay(card: OptionCardData, detail: string) {
  const display: Display = card.yourComputer
    ? { source: "device", icon: "computer", title: t("toolApproval.origin.computer"), scope: t("toolApproval.once") }
    : describeTool(approvalTool(card) ?? "", detail, card.checkinStatusApp);
  const held = card.tool === "run_cli" && card.heldCode === "approval.held.sandbox" && parameters(detail)?.background === true
    ? t("toolApproval.backgroundConfirm") : tFromServer(card.heldCode, card.held);
  const missing = held === en["server.toolReview.missing"] || held === t("server.toolReview.missing");
  return { ...display, scope: missing ? t("toolApproval.origin.unknown") : display.scope,
    notice: missing ? t("server.toolReview.missing") : held, missing };
}
