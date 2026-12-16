import { describe, expect, it } from "vitest";

import { appliesNow, directApply } from "./direct-apply.ts";

describe("appliesNow", () => {
  it("applies at Full access and at every other level, with no card of AI Bot's own", () => {
    expect(appliesNow({ fullAccess: true, ownerMustConfirm: false })).toBe("full-access");
    expect(appliesNow({ fullAccess: false, ownerMustConfirm: false })).toBe("level");
  });

  it("waits for the owner only in a Cloud turn the owner did not drive", () => {
    expect(appliesNow({ fullAccess: false, ownerMustConfirm: true })).toBeNull();
  });
});

describe("directApply (routine requests)", () => {
  it("limits Full access to the same bot", () => {
    expect(directApply({ fullAccess: true, botId: "a", targetBotId: "b", blocked: false })).toBeNull();
    expect(directApply({ fullAccess: true, botId: "a", targetBotId: "a", blocked: false })).toBe("full-access");
  });

  it("does not grant a self exemption at other levels", () => {
    expect(directApply({ fullAccess: false, botId: "a", targetBotId: "a", blocked: false })).toBeNull();
  });

  it("keeps the card for another bot, and for everything in a guest-driven turn", () => {
    expect(directApply({ fullAccess: false, botId: "a", targetBotId: "b", blocked: false })).toBeNull();
    expect(directApply({ fullAccess: false, botId: "a", targetBotId: "a", blocked: true })).toBeNull();
  });
});
