import { EventEmitter } from "node:events";
import { expect, it, vi } from "vitest";
import { registerUpdateWork, updateTasks } from "./update-work.ts";
import { WorkspaceBackupMaintenance } from "./workspace-backup-maintenance.ts";

it("lists active Bots once and withholds chat content", () => {
  const rows = updateTasks([{ id: "a", name: "A", color: "red" }, { id: "b", name: "B", color: "blue" }], {
    turn: () => true, routine: id => id === "b", computer: id => id === "a",
    room: true, handoff: true, call: true, maintenance: true,
  });
  expect(rows.map(row => row.kind)).toEqual(["computer", "routine", "room", "call", "maintenance"]);
  expect(rows[0]).toEqual({ id: "a", name: "A", color: "red", kind: "computer" });
});

it("does not count a running Bot twice through the coordinator but protects a handoff between turns", () => {
  const work = { turn: () => true, computer: () => false, routine: () => false, room: false, handoff: true, call: false, maintenance: false };
  expect(updateTasks([{ id: "a", name: "A", color: "red" }], work).map(row => row.kind)).toEqual(["turn"]);
  expect(updateTasks([], work)).toEqual([{ id: "handoff", kind: "handoff" }]);
});

it("locks an idle workspace only for the requesting desktop and resumes after cancellation", async () => {
  const gate = new WorkspaceBackupMaintenance();
  const port = Object.assign(new EventEmitter(), { postMessage: vi.fn() });
  const resume = vi.fn();
  const send = (action: string, id = "request") => port.emit("message", { data: { type: "ai-bot:update-work", id, action } });
  registerUpdateWork(port, () => [], work => gate.run(work, { idle: () => true, pause: vi.fn(), resume, flush: async () => {} }));
  send("inspect");
  expect(gate.active).toBe(false);
  const done = gate.request();
  send("lock");
  await vi.waitFor(() => expect(port.postMessage).toHaveBeenCalledWith(expect.objectContaining({ locked: false, tasks: [{ id: "maintenance", kind: "maintenance" }] })));
  done();
  send("lock");
  await vi.waitFor(() => expect(port.postMessage).toHaveBeenCalledWith(expect.objectContaining({ locked: true })));
  send("release", "stale");
  expect(() => gate.request()).toThrow();
  send("release");
  await vi.waitFor(() => expect(resume).toHaveBeenCalledOnce());
  expect(gate.active).toBe(false);
});
