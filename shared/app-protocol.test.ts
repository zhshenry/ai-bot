import { describe, expect, it } from "vitest";
import { APP_SCHEME, canonicalAppLink } from "./app-protocol.mjs";
import { chatLinkFrom } from "../electron/chat-link.mjs";
import { looksLikeThreadRefUrl, parseThreadRefUrl, threadRefUrl } from "../src/lib/thread-refs";
import { isOrganizationDeepLink } from "../electron/organization-entry.mjs";

describe("app protocol", () => {
  it("normalizes copied links without rewriting their identifiers or query values", () => {
    expect(APP_SCHEME).toBe("aibot");
    for (const scheme of ["aibot", "AIBOT"]) {
      expect(canonicalAppLink(` ${scheme}://thread/abc%20def?bot=id%2Fpart `)).toBe("aibot://thread/abc%20def?bot=id%2Fpart");
    }
  });
  it("rejects unrelated protocols and lookalike scheme names", () => {
    for (const value of [null, {}, "https://example.com", "javascript:alert(1)", "OPENMAUSBOT://thread/a", "omb://thread/a", "aibot.evil://thread/a", "aibot:thread/a", "aibot:/thread/a"]) expect(canonicalAppLink(value)).toBeNull();
  });
  it("preserves existing conversation and organization identifiers in current links", () => {
    const ref = { threadId: "existing-thread", botId: "existing-bot" };
    expect(threadRefUrl(ref)).toBe("aibot://thread/existing-thread?bot=existing-bot");
    const old = "aibot://thread/existing-thread?bot=existing-bot";
    expect(chatLinkFrom(old)).toBe(threadRefUrl(ref));
    expect(parseThreadRefUrl(old)).toEqual(ref);
    expect(looksLikeThreadRefUrl(old)).toBe(true);
    expect(isOrganizationDeepLink("aibot://organization")).toBe(true);
    expect(isOrganizationDeepLink("aibot://organization?token=secret")).toBe(false);
  });
});
