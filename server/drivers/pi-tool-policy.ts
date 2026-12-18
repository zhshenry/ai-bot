import type { ApprovalMode } from "../../shared/approval-mode.ts";
import { effectiveOutboundPolicy, isOutboundTool, isReadOnlyTool, type OutboundPolicy } from "../../shared/outbound.ts";
import type { ChatToolCallView } from "./chat-mcp-tools.ts";

export type PiToolDecision = "allow" | "ask" | "review";

export function mcpConfirmationRequired(call: ChatToolCallView, mode: ApprovalMode | undefined, outbound?: OutboundPolicy): boolean {
  const tool = call.permissionTool;
  if (!call.ask || call.kind || !tool?.startsWith("mcp__") || isReadOnlyTool(tool)) return false;
  const action = tool.split("__").at(-1)!.replace(/([a-z])([A-Z])/g, "$1_$2").toLowerCase().replaceAll("-", "_");
  if (/(?:^|_)(?:delete|remove|destroy)_(?:repository|repo)$|(?:^|_)(?:permissions?|collaborators?|access|visibility)(?:_|$)|(?:add|remove|update)_team_(?:to_|from_)?(?:repository|repo)/.test(action)) return true;
  if (/(?:repository|repo)/.test(action) && ["private", "visibility", "permissions", "access"].some(key => Object.hasOwn(call.input, key))) return true;
  const send = isOutboundTool(tool) || /(?:^|_)(?:create_issue|issue_write|comment_write|post_comment)$/.test(action);
  return send && effectiveOutboundPolicy(outbound, mode === "full").policy === "ask";
}

const FILE_READS = new Set(["list_files", "read_file", "inspect_files", "list_file_revisions"]);
const DESKTOP_READS = new Set(["screenshot", "get_desktop_state", "get_window_state", "get_window_tree", "list_windows", "get_screen_info", "get_mouse_position", "get_accessibility_tree", "get_cursor_position", "get_screen_size", "list_apps"]);

const BROWSER_READS = new Set(["agent_browser_get_text", "agent_browser_get_url", "agent_browser_get_title", "agent_browser_status",
  "agent_browser_read", "agent_browser_snapshot", "agent_browser_screenshot", "agent_browser_scroll"]);

export function piToolDecision(mode: ApprovalMode | undefined, call: ChatToolCallView, authorizedBrowser = false): PiToolDecision {
  if (call.alwaysConfirm) return "ask";
  if (mode === "auto" && authorizedBrowser && call.kind === "browser" && BROWSER_READS.has(call.operation ?? "")) {
    const safeKeys = ["ref", "selector", "offset", "maxChars", "dx", "dy", "fullPage", "includeImage"];
    if (Object.keys(call.input).every(key => safeKeys.includes(key) || (call.operation === "agent_browser_snapshot" && key === "inspect") || (key === "save" && call.input[key] === false))) return "allow";
  }
  if (call.kind === "host-desktop") return DESKTOP_READS.has(call.operation ?? "") ? "allow" : "ask";
  if (call.kind === "host-file") {
    if (call.operation === "trash_files" || call.operation === "restore_file_revision" || call.operation === "write_file" && call.input.overwrite === true) return "ask";
    if (FILE_READS.has(call.operation ?? "")) return "allow";
    if (mode === "auto" && (call.operation === "make_folder" || call.operation === "write_file" && call.input.overwrite !== true)) return "allow";
  }
  if (!call.ask || mode === "full") return "allow";
  return mode === "auto" ? "review" : "ask";
}
