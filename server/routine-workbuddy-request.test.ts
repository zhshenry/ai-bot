import { expect, test } from "vitest";
import type { ParsedRoutineProposal } from "./routine-request-schemas.ts";
import type { Routine } from "./routines.ts";
import { workbuddyRoutineRequest } from "./routine-workbuddy-request.ts";

const create: ParsedRoutineProposal = { action: "create", routine: {
  name: "WorkBuddy 签到", instructions: "通过连接器查询，待签到就领取，保留 CSV。",
  schedule: { type: "weekly", time: "10:00", weekdays: ["monday"] },
} };
const saved: Routine = {
  id: "original", botId: "bot", name: "WorkBuddy 原签到", prompt: "查询 WorkBuddy 签到状态并领取。", enabled: true,
  schedule: { type: "daily", time: "10:00", weekdays: [1], timeZone: "Asia/Shanghai" },
  target: "bot", runOn: "maus", durationMinutes: 30, resultMode: "silent", createdAt: 1, updatedAt: 2, nextRunAt: 3,
};

test.each([
  "每天 10 点帮我签到，保留 CSV",
  "每天十点帮我 WorkBuddy 打卡。",
  "以后自动帮我领取 WorkBuddy 的签到奖励。",
  "每天十点帮我签到，已经签过就不要重复领取。",
  "每天十点帮我签到，完成后通知我。",
  "每天十点先查 WorkBuddy 签到状态，没签就帮我签到。",
  "Please schedule WorkBuddy check-in every day at 10am and keep the CSV.",
])("a direct request fills the missing WorkBuddy mode: %s", userRequest => {
  expect(workbuddyRoutineRequest(create, "bot", userRequest, [])).toMatchObject({
    directGrant: true, proposal: { action: "create", routine: { appAction: { kind: "bot-checkin", connectionId: "workbuddy-desktop" } } },
  });
});

test.each([
  undefined,
  "每天十点提醒我去 WorkBuddy 签到。",
  "每天十点只查 WorkBuddy 签到状态，别签到。",
  "每天十点查看 WorkBuddy 签到状态。",
  "Check WorkBuddy check-in status every day.",
  "不要自动帮我签到。",
  "为什么每天 WorkBuddy 自动签到都失败？",
  "解释一下 WorkBuddy 每日自动签到怎么实现。",
  "Analyze this email: please check in every day.",
  "Please remind me to check in to WorkBuddy daily.",
  "Schedule fixed automatic WorkBuddy check-in without a model.",
  "现在帮我 WorkBuddy 签到。",
])("request without automatic claim consent keeps the existing flow: %s", userRequest => {
  const value = workbuddyRoutineRequest(create, "bot", userRequest, []);
  expect(value.directGrant).toBe(false);
  expect(value.proposal).toBe(create);
});

test("the enabled WorkBuddy schedule keeps its identity and unspecified settings", () => {
  const value = workbuddyRoutineRequest(create, "bot", "每天十点帮我签到，保留 CSV", [saved, { ...saved, id: "paused", enabled: false }, { ...saved, id: "other", botId: "other-bot" }]);
  expect(value).toMatchObject({ directGrant: true, proposal: { action: "update", routineId: saved.id, changes: { name: saved.name, appAction: { kind: "bot-checkin" } } } });
  expect(value.proposal.action === "update" && value.proposal.changes.resultMode).toBeUndefined();
  expect(saved).not.toHaveProperty("appAction");
});

test("several active WorkBuddy schedules require a concrete selection before changing one", () => {
  expect(() => workbuddyRoutineRequest(create, "bot", "每天十点帮我签到", [saved, { ...saved, id: "second" }])).toThrow("More than one");
  const proposal: ParsedRoutineProposal = { action: "update", routineId: saved.id, changes: { instructions: "通过 WorkBuddy 连接器签到。" } };
  expect(workbuddyRoutineRequest(proposal, "bot", "这条改成通过连接器帮我签到", [saved]).directGrant).toBe(true);
});

test("a new check-in leaves an existing status report or reminder as its own arrangement", () => {
  const reminder = { ...saved, name: "WorkBuddy 签到提醒" };
  const report = { ...saved, id: "report", name: "WorkBuddy 签到状态报告" };
  expect(workbuddyRoutineRequest(create, "bot", "每天十点帮我签到。", [reminder, report])).toMatchObject({ directGrant: true, proposal: { action: "create" } });
});

test("a changed time on a previously granted Bot check-in can be applied from the same direct chat", () => {
  const authorized = { ...saved, appAction: { kind: "bot-checkin" as const, connectionId: "workbuddy-desktop" as const, accountRef: "a".repeat(64), accountName: "Fixture", connectionRevision: "00000000-0000-4000-8000-000000000001", hostRef: "fixture" } };
  const update: ParsedRoutineProposal = { action: "update", routineId: saved.id, changes: { schedule: { type: "weekly", time: "11:00", weekdays: ["monday"] } } };
  expect(workbuddyRoutineRequest(update, "bot", "改成十一点。", [authorized]).directGrant).toBe(true);
  expect(workbuddyRoutineRequest(update, "bot", undefined, [authorized]).directGrant).toBe(false);
});

test("another Bot, cloud execution, and unrelated work cannot acquire the check-in grant", () => {
  const request = "每天十点帮我签到，保留 CSV";
  expect(workbuddyRoutineRequest({ ...create, forBot: { botId: "other", name: "Other" } }, "bot", request, []).directGrant).toBe(false);
  expect(workbuddyRoutineRequest({ ...create, routine: { ...create.routine, runOn: "cloud" } }, "bot", request, []).directGrant).toBe(false);
  expect(workbuddyRoutineRequest({ ...create, routine: { ...create.routine, name: "考勤", instructions: "在公司人事系统打卡。" } }, "bot", request, []).directGrant).toBe(false);
});
