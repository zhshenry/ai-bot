import type { ApprovalMode } from "../../shared/approval-mode.ts";
import type { ChatToolCallView } from "./chat-mcp-tools.ts";

export type PiToolDecision = "allow" | "ask" | "review";

const FILE_READS = new Set(["list_files", "read_file", "inspect_files", "list_file_revisions"]);
const DESKTOP_READS = new Set(["screenshot", "get_desktop_state", "get_window_state", "get_window_tree", "list_windows", "get_screen_info", "get_mouse_position", "get_accessibility_tree", "get_cursor_position", "get_screen_size", "list_apps"]);

export function piToolDecision(mode: ApprovalMode | undefined, call: ChatToolCallView): PiToolDecision {
  if (call.alwaysConfirm) return "ask";
  if (call.kind === "host-desktop") return DESKTOP_READS.has(call.operation ?? "") ? "allow" : "ask";
  if (call.kind === "host-file") {
    if (call.operation === "trash_files" || call.operation === "restore_file_revision" || call.operation === "write_file" && call.input.overwrite === true) return "ask";
    if (FILE_READS.has(call.operation ?? "")) return "allow";
    if (mode === "auto" && (call.operation === "make_folder" || call.operation === "write_file" && call.input.overwrite !== true)) return "allow";
  }
  if (!call.ask || mode === "full") return "allow";
  return mode === "auto" ? "review" : "ask";
}
