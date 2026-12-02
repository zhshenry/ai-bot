import { expect, it } from "vitest";
import { isSelfBotSetting } from "./self-bot-settings.ts";

it("allows only single-target self profile writes, never global, batch, permission or peer writes", () => {
  for (const id of ["bots.name", "bots.color", "bots.picture", "bots.avatar"]) {
    expect(isSelfBotSetting(id, { botId: "self" }, "self")).toBe(true);
    expect(isSelfBotSetting(id, { botId: "peer" }, "self")).toBe(false);
    expect(isSelfBotSetting(id, { botIds: ["self"] }, "self")).toBe(false);
    expect(isSelfBotSetting(id, { botId: "self", restore: [] }, "self")).toBe(false);
  }
  expect(isSelfBotSetting("bots.settings", { botId: "self", voice: "Warm", soul: "Role", notifications: false }, "self")).toBe(true);
  for (const field of ["computer", "memoryEnabled", "alwaysAllow", "approvalMode", "toolsOff", "browser", "section", "modelSelection"]) {
    expect(isSelfBotSetting("bots.settings", { botId: "self", [field]: true }, "self")).toBe(false);
  }
  expect(isSelfBotSetting("sidebar.groups", { botId: "self" }, "self")).toBe(false);
  expect(isSelfBotSetting("bots.sidebarHidden", { botId: "self", hidden: true }, "self")).toBe(false);
});
