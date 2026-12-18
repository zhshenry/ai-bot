import { expect, it } from "vitest";
import { toolStorageRefusal } from "./internal-storage-guard.ts";
import { trackingWrite } from "./routine-progress.ts";

it("intercepts a tracking write before computer approval, even before creating the schedule", async () => {
  const input = { path: "C:\\work\\freefall-watch-state.json", content: '{"last_commit_sha":"abc","checked_at":"today"}' };
  const shown = { kind: "host-file", operation: "write_file", input };
  expect(await toolStorageRefusal(shown, undefined, () => [{ source: "user-instruction", messageId: "m", text: "每天看两次这个库有没有更新" }])).toContain("initial_state_json");
  expect(await toolStorageRefusal(shown, undefined, () => [
    { source: "owner-routine", messageId: "task", text: "Check for changes" },
    { source: "user-instruction", messageId: "prior", text: "freefall-watch-state.json" },
  ])).toContain("routine_state_read");
  expect(trackingWrite({ ...input, path: "C:\\work\\watch.json" }, "定时查看")).toBe(true);
  expect(trackingWrite({ ...input, path: "C:\\work\\alerts.jsonl", content: "{}" }, "定时巡检")).toBe(true);
  expect(trackingWrite(input, "请生成 freefall-watch-state.json")).toBe(false);
  expect(trackingWrite({ path: "state.json", content: "{}" }, "修复项目配置")).toBe(false);
  expect(trackingWrite({ path: "report.xlsx", content: "" }, "每天导出报告")).toBe(false);
});
