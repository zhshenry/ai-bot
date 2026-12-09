import { describe, expect, it } from "vitest";

import { approvalModeOptionsFor, simpleApprovalName } from "./approval-mode-options";

describe("simpleApprovalName", () => {
  it.each(["pi-agent", "codex", "claudeAgent"])("names every level as Advanced mode's selector does for %s", (driverKind) => {
    for (const option of approvalModeOptionsFor(driverKind)) {
      if (option.mode === "custom") continue;
      expect(simpleApprovalName(option.mode, driverKind)).toBe(option.label);
    }
  });

  it("describes Pi's actual reviewer and retained protections", () => {
    const options = approvalModeOptionsFor("pi-agent");
    expect(options.find(option => option.mode === "auto")?.description).toBe("AI reviews independently");
    expect(options.find(option => option.mode === "full")?.description).toBe("Runs authorized actions directly. Limits and confirmations stay.");
    expect(options.find(option => option.mode === "full")?.label).toBe("Automatic execution");
  });

  it("keeps Custom short, without the config file Advanced mode names", () => {
    expect(simpleApprovalName("custom", "codex")).toBe("Custom");
  });
});
