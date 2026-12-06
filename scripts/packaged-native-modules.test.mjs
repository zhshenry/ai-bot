import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { parse } from "yaml";

const root = fileURLToPath(new URL("..", import.meta.url));
const temporaryDirectories = [];
afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

/** Every package the server loads at runtime through nativeRequire, which the bundle cannot include. */
function nativelyRequired() {
  const names = new Set();
  for (const file of readdirSync(join(root, "server"), { recursive: true })) {
    if (!file.endsWith(".ts") || file.endsWith(".test.ts")) continue;
    for (const [, name] of readFileSync(join(root, "server", file), "utf8").matchAll(/nativeRequire\([^)]*\)\(\s*"([^"]+)"\s*\)/g)) names.add(name);
  }
  return [...names].sort();
}

describe("packaged native modules", () => {
  it("ships the Windows file guard outside ASAR after preparing it", () => {
    const config = parse(readFileSync(join(root, "electron-builder.yml"), "utf8"));
    const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
    expect(config.win.extraResources).toContainEqual({ from: ".aibot-scratch/build/native/file-guard/win32-x64/aibot-file-guard.exe", to: "file-guard/aibot-file-guard.exe" });
    expect(manifest.scripts["package:prepare"]).toContain("pnpm build:file-guard");
  });
  it("ships every shared module imported by the desktop", () => {
    const { files } = parse(readFileSync(join(root, "electron-builder.yml"), "utf8"));
    for (const file of readdirSync(join(root, "electron"), { recursive: true })) {
      if (!/\.(mjs|cjs)$/.test(file) || /(?:\.test\.|\.node-test\.)/.test(file)) continue;
      const source = readFileSync(join(root, "electron", file), "utf8");
      for (const [, module] of source.matchAll(/(?:from|import)\s*["'](\.\.\/shared\/[^"']+)["']/g)) {
        expect(files, file + " imports " + module).toContain(module.slice(3));
      }
    }
  });

  it("finds the Data engine and chart rendering loads in the server", () => {
    expect(nativelyRequired()).toEqual(["@duckdb/node-api", "@resvg/resvg-js"]);
  });

  it("declares every natively required package in the npm manifest at the app's exact pin", () => {
    const checkout = mkdtempSync(join(tmpdir(), "aibot-npm-package-"));
    temporaryDirectories.push(checkout);
    const pins = Object.fromEntries(nativelyRequired().map((name, i) => [name, `9.9.${i}`]));
    writeFileSync(join(checkout, "package.json"), JSON.stringify({ name: "ai-bot", version: "0.0.1", dependencies: { ...pins, react: "19.0.0" } }));
    for (const file of [".aibot-scratch/build/server/index.js", ".aibot-scratch/build/server/ai-bot.js", ".aibot-scratch/build/ui/index.html", "LICENSE", "NOTICE"]) {
      mkdirSync(join(checkout, file, ".."), { recursive: true });
      writeFileSync(join(checkout, file), "");
    }
    mkdirSync(join(checkout, "scripts"));
    copyFileSync(join(root, "scripts", "build-npm-package.mjs"), join(checkout, "scripts", "build-npm-package.mjs"));
    execFileSync(process.execPath, [join(checkout, "scripts", "build-npm-package.mjs")], { stdio: "pipe" });
    const manifest = JSON.parse(readFileSync(join(checkout, "release", "npm", "package.json"), "utf8"));
    expect(manifest.dependencies).toEqual(pins);
    expect(manifest).toMatchObject({ name: "ai-bot", private: true, bin: { "ai-bot": "cli.js" } });
    expect(manifest.dependencies).not.toHaveProperty("@1password/sdk");
  });

});
