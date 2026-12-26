import { expect, test, vi } from "vitest";
import { continueWorkBuddyChat } from "./workbuddy-chat.ts";

function fixture(states: unknown[]) {
  let revoked = false;
  const controller = new AbortController(), assert = () => { if (revoked) throw new Error("Revoked"); };
  const request = vi.fn(async (operation: string): Promise<any> => {
    assert();
    if (operation === "poll") return states.length > 1 ? states.shift() : states[0];
    return operation === "cancel" ? { requested: true, current: { processing: false } } : {};
  });
  const answer = vi.fn(async (_request: unknown): Promise<any> => ({ behavior: "allow" })), settled = vi.fn();
  const access = { request, assert, revision: "fixture", identity: "owned", account: "fixture-user", source: { profile: "owned", installation: "owned", authFile: "owned" } };
  const activity = vi.fn();
  const run = () => continueWorkBuddyChat({ access, sessionId: "native-chat", project: "C:/owned/project", task: "Only analyse", signal: controller.signal, answer, settled, activity });
  return { request, answer, settled, activity, run, controller, revoke: () => { revoked = true; } };
}

test("only an exact completed prompt with a known reason is reported successful", async () => {
  const f = fixture([{ phase: "completed", reason: "unknown", text: "Partial" }]);
  expect(JSON.parse((await f.run()).text)).toMatchObject({ sessionId: "native-chat", status: "unverified", response: "Partial" });
  expect(f.request.mock.calls.filter(([operation]) => operation === "start")).toHaveLength(1);
  expect(f.request.mock.calls.at(-1)?.[0]).toBe("release");
});

test("native structured questions receive an answer dictionary rather than arbitrary approval text", async () => {
  const f = fixture([{ phase: "running", text: "", pending: [{ requestId: "question-1", type: "questionRequest", request: { questions: [{ question: "Which branch?", options: [{ label: "dev" }, { label: "main" }] }] } }] }, { phase: "completed", reason: "end_turn", text: "Done" }]);
  f.answer.mockResolvedValue({ behavior: "answer", message: "dev" });
  expect((await f.run()).ok).toBe(true);
  expect(f.request).toHaveBeenCalledWith("answer", expect.objectContaining({ sessionId: "native-chat", requestId: "question-1", allow: true, answer: { "Which branch?": "dev" } }));
  expect(f.answer.mock.calls[0][0]).toMatchObject({ requestType: "question" });
});

test("unknown native inputs do not become permissions and failed responses stop without replay", async () => {
  const unknown = fixture([{ phase: "running", pending: [{ requestId: "pick", type: "questionRequest", request: { inputType: "poi_pick" } }] }]);
  expect(JSON.parse((await unknown.run()).text).status).toBe("stopped"); expect(unknown.answer).not.toHaveBeenCalled();
  const failed = fixture([{ phase: "running", pending: [{ requestId: "permission", type: "permissionRequest", request: { toolCall: { rawInput: { name: "Write" } } } }] }]);
  failed.answer.mockRejectedValue(new Error("Closed"));
  expect(JSON.parse((await failed.run()).text).status).toBe("stopped");
  expect(failed.request.mock.calls.filter(([operation]) => operation === "start")).toHaveLength(1);
  expect(failed.request.mock.calls.filter(([operation]) => operation === "cancel")).toHaveLength(1);
});

test("revocation discards collected text and refuses subsequent writes", async () => {
  const f = fixture([{ phase: "running", text: "Private result", pending: [{ requestId: "permission", type: "permissionRequest", request: {} }] }]);
  f.answer.mockImplementation(async () => { f.revoke(); throw new Error("Revoked"); });
  const result = JSON.parse((await f.run()).text);
  expect(result).toMatchObject({ status: "unverified", response: "" });
  expect(f.request.mock.calls.some(([operation]) => operation === "answer")).toBe(false);
});

test("tool activity and free input are relayed without serializing credentials or auto-answering", async () => {
  const f = fixture([{ phase: "running", updates: [{ id: "tool", type: "tool_call", title: "Read file" }, { id: "tool", type: "tool_call_update", status: "completed" }],
    pending: [{ requestId: "ask", type: "questionRequest", request: { question: "Which file?" } },
      { requestId: "allow", type: "permissionRequest", request: { toolCall: { rawInput: { name: "Read", file_path: "demo.ts", apiKey: "hidden" } } } }] },
    { phase: "completed", reason: "stop" }]);
  f.answer.mockResolvedValueOnce({ behavior: "answer", message: "demo.ts" });
  expect((await f.run()).ok).toBe(true);
  expect(f.activity.mock.calls.map(([event]) => event.type)).toEqual(["item.started", "item.updated", "item.completed"]);
  expect(f.answer.mock.calls[0][0]).toMatchObject({ requestType: "question", questions: [{ question: "Which file?", options: [] }] });
  expect(f.answer.mock.calls[1][0]).toMatchObject({ requestType: "permission", summary: expect.stringContaining("demo.ts") });
  expect((f.answer.mock.calls[1][0] as any).summary).not.toContain("hidden");
});
