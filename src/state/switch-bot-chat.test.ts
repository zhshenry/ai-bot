import { beforeEach, expect, it, vi } from "vitest";
import { api, ApiError } from "./api";
import { switchBotChat } from "./switch-bot-chat";

vi.mock("./api", async (original) => ({ ...await original<typeof import("./api")>(), api: vi.fn() }));
const request = vi.mocked(api);
const refused = (status = 409, threadId: unknown = "main") => new ApiError("read only", status, { threadId });
beforeEach(() => request.mockReset());

it.each([false, true])("follows the server's chat once with the same paging mode (whole: %s)", async (whole) => {
  request.mockRejectedValueOnce(refused()).mockResolvedValueOnce({ bot: { threadId: "main" } });
  expect(await switchBotChat("bot", "old", { whole })).toMatchObject({ returnedToMain: true, bot: { threadId: "main" } });
  expect(request.mock.calls.map(([path]) => path)).toEqual([`/api/bots/bot/tasks/old${whole ? "" : "?messages=80"}`, `/api/bots/bot/tasks/main${whole ? "" : "?messages=80"}`]);
  expect(request.mock.calls.every(([, init]) => init?.body === "{}")).toBe(true);
});

it.each([
  [403, "main"], [404, "main"], [500, "main"], [409, undefined], [409, ""], [409, "old"], [409, "../other"], [409, 42],
])("does not follow an unrelated refusal or invalid destination (%s, %s)", async (status, threadId) => {
  const error = new ApiError("refused", status as number, { threadId });
  request.mockRejectedValueOnce(error);
  await expect(switchBotChat("bot", "old")).rejects.toBe(error);
  expect(request).toHaveBeenCalledOnce();
});

it("stops when the canonical destination is also refused", async () => {
  const second = refused(409, "newer-main");
  request.mockRejectedValueOnce(refused()).mockRejectedValueOnce(second);
  await expect(switchBotChat("bot", "old")).rejects.toBe(second);
  expect(request).toHaveBeenCalledTimes(2);
});

it("does not follow a historical link after the person has navigated away", async () => {
  request.mockRejectedValueOnce(refused());
  expect(await switchBotChat("bot", "old", { isCurrent: () => false })).toEqual({});
  expect(request).toHaveBeenCalledOnce();
});
