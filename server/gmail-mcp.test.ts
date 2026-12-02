import { describe, expect, it, vi } from "vitest";
import { gmailApprovalPrompt, isGmailMcp } from "../shared/gmail-mcp.ts";
import { callGmailWithApprovals } from "./gmail-mcp.ts";

const form = { mode: "form", message: "To: fixture@example.test\nSubject: Review", requestedSchema: { type: "object", required: ["approval_choice"], properties: { approval_choice: { type: "string", title: "Send this message?", enum: ["ALLOW_ONCE", "ALLOW_TOOL_ALWAYS", "DENY_ONCE"] } } } };
const challenge = (state = "opaque-binding") => ({ resultType: "input_required", requestState: state, inputRequests: { approval_choice: { method: "elicitation/create", params: form } } });
const complete = { resultType: "complete", content: [{ type: "text", text: "sent-once" }] };
const params = { name: "send_message", arguments: { to: "fixture@example.test", subject: "Review" } };

describe("Gmail official MCP approvals", () => {
  it("identifies only the exact official endpoint", () => {
    expect(isGmailMcp("https://gmailmcp.googleapis.com/mcp/v1/")).toBe(true);
    for (const url of ["https://gmailmcp.googleapis.com.evil.test/mcp/v1", "http://gmailmcp.googleapis.com/mcp/v1", "https://gmailmcp.googleapis.com/mcp/v1?key=x", "https://user@gmailmcp.googleapis.com/mcp/v1", "https://gmailmcp.googleapis.com/mcp/v1self"]) expect(isGmailMcp(url)).toBe(false);
  });
  it("returns ordinary read results without asking", async () => {
    const elicit = vi.fn();
    expect(await callGmailWithApprovals(params, async () => complete, new AbortController().signal, elicit)).toEqual(complete);
    expect(elicit).not.toHaveBeenCalled();
  });
  it("bridges structured-only modern results to the legacy MCP content contract", async () => {
    expect(await callGmailWithApprovals(params, async () => ({ resultType: "complete", structuredContent: { id: "fixture-1" } }), new AbortController().signal))
      .toEqual({ resultType: "complete", structuredContent: { id: "fixture-1" }, content: [] });
  });
  it("preserves arguments and the opaque binding, offering only allow once or deny", async () => {
    const send = vi.fn().mockResolvedValueOnce(challenge()).mockResolvedValueOnce(complete);
    const input = structuredClone(params);
    const elicit = vi.fn(async (_form: Record<string, unknown>) => { input.arguments.to = "changed@example.test"; return { action: "accept" as const, content: { approval_choice: "ALLOW_ONCE" } }; });
    expect(await callGmailWithApprovals(input, send, new AbortController().signal, elicit)).toEqual(complete);
    expect(send.mock.calls[1]![0]).toEqual({ ...params, requestState: "opaque-binding", inputResponses: { approval_choice: { action: "accept", content: { approval_choice: "ALLOW_ONCE" } } } });
    expect(elicit.mock.calls[0]![0]).toMatchObject({ requestedSchema: { properties: { approval_choice: { enum: ["ALLOW_ONCE", "DENY_ONCE"] } } } });
  });
  it.each([undefined, async () => ({ action: "decline" as const }), async () => ({ action: "accept" as const, content: { approval_choice: "ALLOW_TOOL_ALWAYS" } })])("fails closed when approval is missing, declined or attempts a lasting grant", async elicit => {
    const send = vi.fn().mockResolvedValueOnce(challenge()).mockResolvedValueOnce(complete);
    expect(await callGmailWithApprovals(params, send, new AbortController().signal, elicit)).toMatchObject({ isError: true });
    expect(send.mock.calls[1]![0].inputResponses).toEqual({ approval_choice: { action: "decline" } });
  });
  it("does not accept replay state supplied by a tool caller", async () => {
    const send = vi.fn(async (_params: Record<string, unknown>) => complete);
    await callGmailWithApprovals({ ...params, requestState: "forged", inputResponses: { approval_choice: "ALLOW_ONCE" } }, send, new AbortController().signal);
    expect(send.mock.calls[0]![0]).toEqual(params);
  });
  it("refuses unsupported forms without resuming the action", async () => {
    const send = vi.fn(async () => ({ ...challenge(), inputRequests: { password: { method: "elicitation/create", params: { mode: "form", message: "Password", requestedSchema: {} } } } }));
    await expect(callGmailWithApprovals(params, send, new AbortController().signal, vi.fn())).rejects.toThrow("unsupported confirmation");
    expect(send).toHaveBeenCalledTimes(1);
    expect(gmailApprovalPrompt({ ...form, mode: "url" })).toBeNull();
  });
  it("honors cancellation while waiting without sending a continuation", async () => {
    const abort = new AbortController(), send = vi.fn(async () => challenge());
    await expect(callGmailWithApprovals(params, send, abort.signal, async () => { abort.abort(); return { action: "accept", content: { approval_choice: "ALLOW_ONCE" } }; })).rejects.toThrow();
    expect(send).toHaveBeenCalledTimes(1);
  });
});
