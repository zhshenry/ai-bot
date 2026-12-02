import { existsSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";

const root = new URL("../../", import.meta.url);
const text = (file: string) => readFileSync(new URL(file, root), "utf8");

it("does not build or package retired account, relay, phone or enterprise services", () => {
  for (const file of ["companion/package.json", "relay/package.json", "cloudflare/control-plane/package.json", "packages/phone-protocol/package.json", "server/phone-secret.ts", "server/cli-phone-setup.ts", "server/enterprise.ts"]) expect(existsSync(new URL(file, root)), file).toBe(false);
  const app = JSON.parse(text("package.json"));
  for (const name of Object.keys(app.scripts)) expect(name).not.toMatch(/companion|control-plane/);
  expect(app.dependencies).not.toHaveProperty("@hpke/core");
  expect(text("electron-builder.yml")).not.toMatch(/from: (?:dist-companion|enterprise|third_party\/hpke-js)/);
  expect(text("scripts/build-npm-package.mjs")).not.toContain("enterpriseBundle");
});

it("native and server code agree on the current owner header and CUA identity", () => {
  expect(text("electron/desktop-server-auth.cjs")).toContain('"X-AI-Bot-Desktop-Owner"');
  expect(text("server/request-auth.ts")).toContain('"x-ai-bot-desktop-owner"');
  for (const file of ["electron/cua.mjs", "electron/cua-linux-runtime.cjs", "server/local-computer.ts"]) {
    expect(text(file), file).toContain('"com.aibot.app"');
    expect([...text(file).matchAll(/["'](com\.[\w.-]+\.app)["']/g)].map(match => match[1]), file).toEqual(["com.aibot.app"]);
  }
  for (const file of ["electron/cua.mjs", "scripts/prepare-cua-win.mjs", "scripts/smoke-cua-win-embedded.mjs"]) expect(text(file), file).toContain("AI_BOT_CUA_SDK_LIBRARY");
});
