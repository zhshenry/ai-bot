import { describe, expect, it } from "vitest";
import { APP_SCHEME, canonicalAppLink } from "./app-protocol.mjs";
import { chatLinkFrom } from "../electron/chat-link.mjs";
import { looksLikeThreadRefUrl, parseThreadRefUrl, threadRefUrl } from "../src/lib/thread-refs";
import { isOrganizationDeepLink } from "../electron/organization-entry.mjs";

describe("app protocol migration", () => {
  it("normalizes copied links without rewriting their identifiers or query values", () => {
    expect(APP_SCHEME).toBe("aibot");
    for (const scheme of ["aibot", "openmausbot", "OPENMAUSBOT"]) {
      expect(canonicalAppLink(` ${scheme}://thread/abc%20def?bot=id%2Fpart `)).toBe("aibot://thread/abc%20def?bot=id%2Fpart");
    }
  });
  it("rejects unrelated protocols and lookalike scheme names", () => {
    for (const value of [null, {}, "https://example.com", "javascript:alert(1)", "openmausbot.evil://thread/a", "openmausbot:thread/a", "aibot:/thread/a"]) expect(canonicalAppLink(value)).toBeNull();
  });
  it("writes current links while keeping old conversation and organization links readable", () => {
    const ref = { threadId: "existing-thread", botId: "existing-bot" };
    expect(threadRefUrl(ref)).toBe("aibot://thread/existing-thread?bot=existing-bot");
    const old = "openmausbot://thread/existing-thread?bot=existing-bot";
    expect(chatLinkFrom(old)).toBe(threadRefUrl(ref));
    expect(parseThreadRefUrl(old)).toEqual(ref);
    expect(looksLikeThreadRefUrl(old)).toBe(true);
    expect(isOrganizationDeepLink("openmausbot://organization")).toBe(true);
    expect(isOrganizationDeepLink("openmausbot://organization?token=secret")).toBe(false);
  });
});
