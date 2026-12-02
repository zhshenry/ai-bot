import { fileURLToPath } from "node:url";

import { build } from "esbuild";
import { describe, expect, it } from "vitest";

import { serverLinesOnly, serverLocalePlugin } from "./server-locale-plugin.mjs";

const SERVER_LINES = fileURLToPath(new URL("../server/server-line-packs.ts", import.meta.url));

describe("the server's bundle of the language packs", () => {
  it("keeps only the lines the server writes", () => {
    expect(serverLinesOnly({ "server.questions.notAsked": "Sent", "chat.turnStopped": "Stopped", "serverish.key": "x" })).toEqual({ "server.questions.notAsked": "Sent" });
  });

  it("carries the retained English and Chinese lines and none of the app screens", async () => {
    const bundled = await build({ entryPoints: [SERVER_LINES], bundle: true, write: false, platform: "node", format: "esm", charset: "utf8", plugins: [serverLocalePlugin], logLevel: "silent" });
    const code = bundled.outputFiles[0]!.text;
    expect(code).toContain("未询问（完全访问）");
    expect(code).not.toContain("An das MausBot-Team gesendet");
    expect(code).toContain("Not asked (Full access)");
    expect(code).not.toContain("notice.openFailed");
    expect(code.length).toBeLessThan(1_000_000);
  });
});
