import { describe, expect, it, vi } from "vitest";
import { createExtractor } from "./extractor/index.ts";
import { bugReportEndpoint, sendDevsReport } from "./devs-report-send.ts";


describe("retired settings services", () => {
  it("keeps extraction disabled without contacting a legacy vendor", async () => {
    const fetch = vi.fn();
    const extractor = createExtractor({ config: () => ({}), fetch });
    expect(await extractor.extract("botExtract", { value: { type: "string" } }, { text: "unit" })).toEqual({ ok: false, reason: "disabled" });
    expect(fetch).not.toHaveBeenCalled();
  });
  it("has no upstream feedback destination by default", async () => {
    expect(bugReportEndpoint({})).toBe("");
    const fetch = vi.fn();
    expect(await sendDevsReport("", {} as never, fetch)).toMatchObject({ ok: false, retry: false });
    expect(fetch).not.toHaveBeenCalled();
  });
});
