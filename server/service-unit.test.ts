import { describe, expect, it } from "vitest";
import { checkSentinelInstall, sentinelCommand, unstableInstallWarning } from "./service-unit.ts";

describe("persistent command paths", () => {
  it("rejects prunable npm cache paths on Windows and preserves permanent installs", () => {
    expect(unstableInstallWarning("C:\\Users\\fixture\\.npm\\_npx\\id\\server.js")).toContain("permanent local AI Bot installation");
    expect(unstableInstallWarning("C:\\Apps\\AI Bot\\server.js")).toBeNull();
  });

  it("keeps paths with spaces as individual Sentinel arguments", () => {
    expect(sentinelCommand({ node: "C:\\Node\\node.exe", script: "C:\\AI Bot\\server.ts", dataDir: "C:\\AI Bot\\data", out: "C:\\AI Bot\\health" })).toEqual([
      "C:\\Node\\node.exe", "--experimental-strip-types", "C:\\AI Bot\\server.ts", "sentinel", "--once", "--data-dir", "C:\\AI Bot\\data", "--out", "C:\\AI Bot\\health",
    ]);
  });

  it("never inspects retired systemd units", () => {
    for (const platform of ["linux", "win32"] as const) expect(checkSentinelInstall(platform, "unused", { exists: () => { throw new Error("must not read"); }, read: () => { throw new Error("must not read"); } })).toEqual({ status: "unsupported" });
  });
});
