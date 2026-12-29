import { describe, expect, it } from "vitest";
import { mcpConfirmationRequired, piToolDecision } from "./pi-tool-policy.ts";

describe("Pi tool decisions", () => {
  it("keeps repository permissions separate from outbound messages and reads", () => {
    const call = (name: string, input = {}) => ({ title: name, input, permissionTool: "mcp__github__" + name, ask: true });
    for (const name of ["delete_repository", "update_repository_permissions", "add_collaborator", "remove_team_from_repository"]) {
      expect(mcpConfirmationRequired(call(name), "full", { policy: "allow" })).toBe(true);
    }
    for (const name of ["create_issue", "issue_write", "add_issue_comment", "create_pull_request_review_comment"]) {
      expect(mcpConfirmationRequired(call(name), "auto", { policy: "ask" })).toBe(true);
      expect(mcpConfirmationRequired(call(name), "full", { policy: "ask" })).toBe(true);
      expect(mcpConfirmationRequired(call(name), "auto", { policy: "allow" })).toBe(false);
    }
    for (const name of ["list_releases", "get_collaborator_permission", "search_repositories", "create_or_update_file"]) {
      expect(mcpConfirmationRequired(call(name), "auto", { policy: "ask" })).toBe(false);
      expect(piToolDecision("auto", call(name))).toBe("review");
    }
  });
  it.each(["snapshot", "get_text", "read", "get_url", "screenshot", "scroll"])("bounds built-in browser %s to task reads", op => {
    const operation = "agent_browser_" + op;
    const call = { kind: "browser" as const, operation, title: operation, input: {}, ask: true };
    expect(piToolDecision("auto", call, true)).toBe("allow");
    expect(piToolDecision("auto", { ...call, input: { save: false } }, true)).toBe("allow");
    expect(piToolDecision("auto", call)).toBe("review");
    expect(piToolDecision("ask", call, true)).toBe("ask");
    expect(piToolDecision("auto", { ...call, kind: undefined }, true)).toBe("review");
    for (const input of [{ save: true }, { url: "https://elsewhere.test" }, { tab: "t2" }])
      expect(piToolDecision("auto", { ...call, input }, true)).toBe("review");
  });
  it.each(["open", "press", "eval", "click", "upload", "status", "tabs", "tab_list"])("reviews browser %s", op => {
    expect(piToolDecision("auto", { title: op, kind: "browser", operation: "agent_browser_" + op, input: {}, ask: true }, true)).toBe("review");
  });
  it("keeps transaction, recovery and desktop confirmation at every level", () => {
    for (const mode of ["ask", "auto", "full"] as const) {
      expect(piToolDecision(mode, { title: "send", input: {}, ask: true, alwaysConfirm: true })).toBe("ask");
      expect(piToolDecision(mode, { title: "file", kind: "host-file", operation: "trash_files", input: {}, ask: true })).toBe("ask");
      expect(piToolDecision(mode, { title: "file", kind: "host-file", operation: "restore_file_revision", input: {}, ask: true })).toBe("ask");
      expect(piToolDecision(mode, { title: "file", kind: "host-file", operation: "write_file", input: { overwrite: true }, ask: true })).toBe("ask");
      expect(piToolDecision(mode, { title: "click", kind: "host-desktop", operation: "click", input: {}, ask: true })).toBe("ask");
    }
  });
  it("uses trusted file metadata, rather than names supplied by a custom MCP server", () => {
    expect(piToolDecision("auto", { title: "read_file", input: {}, ask: true })).toBe("review");
    expect(piToolDecision("auto", { title: "file", kind: "host-file", operation: "read_file", input: {}, ask: true })).toBe("allow");
    expect(piToolDecision("auto", { title: "file", kind: "host-file", operation: "write_file", input: {}, ask: true })).toBe("allow");
    expect(piToolDecision("auto", { title: "file", kind: "host-file", operation: "write_file", input: { overwrite: true }, ask: true })).toBe("ask");
  });
  it("distinguishes all three levels and keeps server-authorized application routes", () => {
    const call = { title: "custom_tool", input: {}, ask: true };
    expect(piToolDecision("ask", call)).toBe("ask");
    expect(piToolDecision("auto", call)).toBe("review");
    expect(piToolDecision("full", call)).toBe("allow");
    expect(piToolDecision("ask", { ...call, ask: false })).toBe("allow");
  });
});
