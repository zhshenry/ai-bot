import { existsSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("does not ship retired Linux host images or deployment entry points", () => {
  for (const file of ["Dockerfile", "electron/cua-linux-runtime.cjs", ".github/workflows/docker.yml", "ops/deploy/fly", "ops/deploy/podman/Containerfile"]) {
    expect(existsSync(new URL("../" + file, import.meta.url)), file).toBe(false);
  }
  const config = readFileSync(new URL("../electron-builder.yml", import.meta.url), "utf8");
  expect(config).toContain("nsis");
  expect(config).not.toMatch(/^linux:/m);
});
