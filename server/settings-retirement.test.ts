import { describe, expect, it, vi } from "vitest";
import { createExtractor } from "./extractor/index.ts";



describe("retired settings services", () => {
  it("keeps extraction disabled without contacting a legacy vendor", async () => {
    const fetch = vi.fn();
    const extractor = createExtractor({ config: () => ({}), fetch });
    expect(await extractor.extract("botExtract", { value: { type: "string" } }, { text: "unit" })).toEqual({ ok: false, reason: "disabled" });
    expect(fetch).not.toHaveBeenCalled();
  });
  
});
