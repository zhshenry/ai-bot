import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(import.meta.dirname, "../..");

describe("upstream distribution retirement", () => {
  it("contains no runnable publisher for the retired repositories or npm package", () => {
    for (const file of ["release", "sync-published-release", "prepare-release", "promote-stable", "npm-package", "connector-release", "contributors", "browser-vendor-windows"]) {
      expect(existsSync(join(root, ".github/workflows", `${file}.yml`)), file).toBe(false);
    }
  });
});
