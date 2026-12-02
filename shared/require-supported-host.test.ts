import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { requireSupportedHost } from "./require-supported-host.mjs";

describe("host support", () => {
  it("rejects Linux and permits Windows before any app state is loaded", () => {
    expect(() => requireSupportedHost("linux")).toThrow("Linux host support has been retired");
    expect(() => requireSupportedHost("win32")).not.toThrow();
  });

  it.each(["server/ai-bot.ts", "server/index.ts", "server/dev-server.ts", "scripts/start-ai-bot.mjs"])("refuses a Linux launch through %s before loading its dependencies", entry => {
    const url = new URL(`../${entry}`, import.meta.url).href;
    const result = spawnSync(process.execPath, ["--input-type=module", "-e", `Object.defineProperty(process, 'platform', { value: 'linux' }); await import(${JSON.stringify(url)});`], { encoding: "utf8", timeout: 15_000 });
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("Linux host support has been retired");
  });

  it("loads the same guard first in the Electron entry", () => {
    expect(readFileSync(new URL("../electron/main.mjs", import.meta.url), "utf8").startsWith('import "../shared/require-supported-host.mjs";')).toBe(true);
    expect(readFileSync(new URL("../electron-builder.yml", import.meta.url), "utf8")).toContain("- shared/require-supported-host.mjs");
  });
});
