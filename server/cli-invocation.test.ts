import { describe, expect, it } from "vitest";

import { cliCommand, cliPrefix } from "./cli-invocation.ts";

describe("cliPrefix", () => {
  it("prints commands the way the CLI was started", () => {
    expect(cliPrefix({}, "/home/me/.npm/_npx/1a2b/node_modules/ai-bot/dist-server/ai-bot.js")).toBe("ai-bot");
    expect(cliPrefix({ npm_command: "exec" }, "/repo/node_modules/vitest/vitest.mjs"), "another tool run by npx").toBe("ai-bot");
    expect(cliPrefix({ npm_lifecycle_event: "bot" }, "/repo/server/ai-bot.ts")).toBe("pnpm bot");
    expect(cliPrefix({ AI_BOT_CLI_PREFIX: "docker compose exec aibot ai-bot" }, "/app/dist-server/ai-bot.js")).toBe("docker compose exec aibot ai-bot");
    expect(cliPrefix({}, "/usr/lib/node_modules/ai-bot/dist-server/ai-bot.js")).toBe("ai-bot");
    expect(cliCommand("pair", {}, "C:\\Users\\me\\AppData\\Local\\npm-cache\\_npx\\9\\node_modules\\ai-bot\\x.js")).toBe("ai-bot pair");
  });
});
