import { describe, expect, it } from "vitest";
import { phonePairingSettingsAction, takePhonePairingRequest } from "./phone-pairing";

describe("retired phone links", () => {
  it("opens the runtime summary without starting pairing", () => {
    expect(phonePairingSettingsAction()).toEqual({ type: "toggleAppSettings", open: true, section: "devices" });
    expect(takePhonePairingRequest("https://fixture.test/?desktop-settings=phone&pair=open&thread=t#here")).toBe("/?thread=t#here");
  });
  it("leaves unrelated links alone", () => {
    expect(takePhonePairingRequest("https://fixture.test/?thread=t")).toBeNull();
  });
});
