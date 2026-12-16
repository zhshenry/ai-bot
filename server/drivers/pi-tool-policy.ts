import type { ApprovalMode } from "../../shared/approval-mode.ts";
import type { ChatToolCallView } from "./chat-mcp-tools.ts";

export type PiToolDecision = "allow" | "ask" | "review";

const FILE_READS = new Set(["list_files", "read_file", "inspect_files", "list_file_revisions"]);
const DESKTOP_READS = new Set(["screenshot", "get_desktop_state", "get_window_state", "get_window_tree", "list_windows", "get_screen_info", "get_mouse_position", "get_accessibility_tree", "get_cursor_position", "get_screen_size", "list_apps"]);

const BROWSER_READS = new Set(["agent_browser_get_text", "agent_browser_get_url", "agent_browser_get_title", "agent_browser_status",
  "agent_browser_read", "agent_browser_snapshot", "agent_browser_screenshot", "agent_browser_scroll"]);

export function piToolDecision(mode: ApprovalMode | undefined, call: ChatToolCallView, authorizedBrowser = false): PiToolDecision {
  if (call.alwaysConfirm) return "ask";
  if (mode === "auto" && authorizedBrowser && call.kind === "browser" && BROWSER_READS.has(call.operation ?? "")) {
    const safeKeys = ["ref", "selector", "offset", "maxChars", "dx", "dy", "fullPage", "includeImage"];
    if (Object.keys(call.input).every(key => safeKeys.includes(key) || (key === "save" && call.input[key] === false))) return "allow";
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
