import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { closeMessageDb, deleteBotMemoryFiles, insertMessage } from "./message-db.ts";
import { memoryReadResponse } from "./memory-read.ts";
import { deleteMemoryDoc } from "./memory-store.ts";
import { memoryFilter } from "./memory-write-policy.ts";
import { buildRecall, conversationPassages, topicPassages } from "./recall.ts";
import { appendMemoryLog, memoryTopicIndex, readMemoryTopic, searchMemoryFiles, writeMemoryTopic } from "./workspace.ts";

let bot: string;
let sequence = 0;
beforeEach(() => { bot = "navigation-" + ++sequence; });
const recall = (message: string, ids: string[] = []) => buildRecall({ botId: bot, message, threadIds: [],
  currentHistory: { threadId: "chat", messageIds: ids }, label: () => "Chat", author: () => "User" })?.text ?? "";
const read = (name: string, extra = {}, enabled = true) => memoryReadResponse(bot,
  new URLSearchParams({ scope: "memory", memoryFile: "memory/" + name, ...extra }), enabled);
const topic = (name: string, body: string, id = bot) => writeMemoryTopic(id, name + ".md", "---\naliases: [reports]\n---\n" + body);
afterEach(() => { vi.restoreAllMocks(); closeMessageDb(); });

it("promotes actively read topics past the directory and recall caps only in their own layer", () => {
  for (let i = 0; i < 42; i++) topic("a" + i, "Daily note " + i);
  topic("zephyr", "Most useful entry");
  expect(memoryTopicIndex(bot)).not.toContain("zephyr");
  expect(recall("my reports")).toContain("Daily note");
  expect(recall("my reports")).not.toContain("Most useful entry");
  expect(read("zephyr.md").status).toBe(200);
  closeMessageDb();
  expect(memoryTopicIndex(bot).split("\n")[0]).toContain("zephyr");
  expect(memoryTopicIndex(bot)).toContain("[previously consulted]");
  expect(recall("my reports")).toContain("Most useful entry");
  expect(topicPassages(bot, "reports a14")[0]?.label).toBe("memory/a14.md");
  topic("aaa", "Other note", "other");
  topic("zephyr", "Other note", "other");
  expect(memoryTopicIndex("other").split("\n")[0]).toContain("aaa");
  deleteBotMemoryFiles(bot);
  expect(memoryTopicIndex(bot)).not.toContain("zephyr");
});

it("does not count failed, raw, paged, disabled or automatic reads as new consultations", () => {
  const id = bot;
  topic("apple", "Example"); topic("zebra", "Z".repeat(6100));
  const first = read("zebra.md", { memoryView: "source" });
  expect(first.status).toBe(200);
  expect(read("zebra.md", { memoryRevision: "0".repeat(64) }).status).toBe(409);
  expect(read("zebra.md", {}, false).status).toBe(403);
  expect(recall("zebra notes")).toContain("ZZZ");
  expect(memoryTopicIndex(id).split("\n")[0]).toContain("apple");
  const page = read("zebra.md").body;
  if (!("revision" in page)) throw Error("Missing page");
  expect(read("zebra.md", { memoryOffset: String(page.next_offset), memoryRevision: page.revision }).status).toBe(200);
  read("apple.md");
  expect(memoryTopicIndex(id).split("\n")[0]).toContain("apple");
  read("zebra.md");
  expect(memoryTopicIndex(id).split("\n")[0]).toContain("zebra");
  deleteMemoryDoc(id, "memory/zebra.md");
  topic("zebra", "Different subject");
  expect(memoryTopicIndex(id).split("\n")[0]).toContain("apple");
});

it("gives a recent consultation more weight than two old ones without dropping older notes", () => {
  const now = Date.now();
  const clock = vi.spyOn(Date, "now").mockReturnValue(now - 90 * 86_400_000);
  topic("apple", "First"); topic("zebra", "Second");
  read("apple.md"); read("apple.md");
  clock.mockReturnValue(now);
  read("zebra.md");
  expect(topicPassages(bot, "my reports").map(hit => hit.label)).toEqual(["memory/zebra.md", "memory/apple.md"]);
  expect(memoryTopicIndex(bot)).toContain("apple.md");
});

it("expands one unambiguous alias on a history miss while retaining the active branch and source", () => {
  writeMemoryTopic(bot, "workbuddy.md", "---\naliases: [打卡, 签到]\n---\n- WorkBuddy preferences");
  insertMessage("chat", { id: "old", role: "user", kind: "text", text: "WorkBuddy at 09:15", at: 1 });
  insertMessage("chat", { id: "branch", role: "user", kind: "text", text: "WorkBuddy at 04:45", at: 2 });
  const message = "以前打卡怎么安排";
  expect(conversationPassages({ botId: bot, message, threadIds: [], currentHistory: { threadId: "chat", messageIds: ["old"] },
    label: () => "Chat", author: () => "User" }, message)).toHaveLength(0);
  const result = recall(message, ["old"]);
  expect(result).toContain('message_id "old"');
  expect(result).toContain("09:15");
  expect(result).not.toContain("04:45");
  expect(recall("以前打卡怎么安排")).not.toContain("09:15");
  insertMessage("chat", { id: "exact", role: "user", kind: "text", text: "以前打卡安排在十一点", at: 3 });
  const direct = recall(message, ["old", "exact"]);
  expect(direct).toContain('message_id "exact"');
  expect(direct).not.toContain("09:15");
  writeMemoryTopic(bot, "qoder.md", "---\naliases: [打卡]\n---\n- Qoder preferences");
  expect(recall("以前打卡怎么安排", ["old"])).not.toContain("09:15");
});

it("keeps check-in receipts in daily logs and historical sources, outside automatic notes", () => {
  const result = "The person's 2026-12-08 WorkBuddy check-in was claimed with reward 100.";
  const reject = memoryFilter(undefined, "write");
  expect(reject(result)).toBe("event");
  expect(reject("今天 Qoder CN 签到失败，连接器超时。")).toBe("event");
  expect(reject("以后签到失败请通知我")).toBeUndefined();
  expect(reject("每日签到成功后，用户希望仅在失败时通知")).toBeUndefined();
  appendMemoryLog(bot, result);
  expect(searchMemoryFiles(bot, "WorkBuddy")[0]?.file).toMatch(/^memory\/log\//);
  writeMemoryTopic(bot, "workbuddy.md", '- 2026-12-08 · from chat "Check" (noticed) · ' + result + "\n- WorkBuddy 以后只通知异常");
  expect(recall("WorkBuddy")).not.toContain("reward 100");
  expect(recall("WorkBuddy")).toContain("只通知异常");
  expect(searchMemoryFiles(bot, "reward").some(hit => hit.file === "memory/workbuddy.md")).toBe(true);
  expect(readMemoryTopic(bot, "workbuddy.md")).toContain(result);
});
