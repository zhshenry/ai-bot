import { describe, expect, it } from "vitest";


import { serveCredentialSaves } from "./credential-patch.mjs";

describe("desktop credential save", () => {
  it("still serves the desktop's own credential:set", async () => {
    const handlers = {};
    serveCredentialSaves({ ipcMain: { handle: (name, fn) => { handlers[name] = fn; } }, localOnly: (_name, handler) => handler, save: async (...args) => args });
    expect(await handlers["credential:set"]({}, "openaiApiKey", "k", { everyClaudeBot: false })).toEqual(["openaiApiKey", "k", { everyClaudeBot: false }]);
  });
});
