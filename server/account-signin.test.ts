import { describe, expect, it } from "vitest";

import { allowedScopes, createEmailSignIn, parseAllowList, signInEnabled } from "./account-signin.ts";
import type { MailMessage } from "./sign-in-mail.ts";

describe("the sign-in allow-list", () => {
  it("splits on commas, spaces and newlines and ignores case", () => {
    expect(parseAllowList(" Her@Example.test, @Agentada.test\nstaff@example.test ")).toEqual(["her@example.test", "@agentada.test", "staff@example.test"]);
    expect(parseAllowList(undefined)).toEqual([]);
  });

  it("maps addresses and @domains to scopes, and never matches a look-alike domain", () => {
    const list = { admins: ["her@example.test", "@agentada.test"], members: ["staff@example.test", "@partner.test"] };
    expect(allowedScopes("HER@example.test", list)).toEqual(["admin", "client"]);
    expect(allowedScopes("anyone@agentada.test", list)).toEqual(["admin", "client"]);
    expect(allowedScopes("staff@example.test", list)).toEqual(["client"]);
    expect(allowedScopes("x@partner.test", list)).toEqual(["client"]);
    expect(allowedScopes("x@evilagentada.test", list)).toBeNull();
    expect(allowedScopes("x@agentada.test.evil", list)).toBeNull();
    expect(allowedScopes("@agentada.test", list)).toBeNull();
    expect(allowedScopes("stranger@example.test", list)).toBeNull();
    expect(signInEnabled(list)).toBe(true);
    expect(signInEnabled({ admins: [], members: [] })).toBe(false);
  });
});

describe("self-hosted email sign-in", () => {
  it("issues one-use codes through the configured mail server and grants only current scopes", async () => {
    const sent: MailMessage[] = [];
    const allow = { admins: ["her@example.test"], members: ["@team.test"] };
    const signIn = createEmailSignIn({ allow: () => allow, env: { AI_BOT_SIGNIN_SMTP_URL: "smtp://localhost:25", AI_BOT_SIGNIN_SMTP_FROM: "signin@example.test" }, mailTransport: { sendMail: async message => { sent.push(message); } } });
    const code = () => /(\d{4}) (\d{4})/.exec(sent.at(-1)!.text)!.slice(1).join("");
    expect(signIn.enabled()).toBe(true);
    expect(await signIn.start("nobody@example.test")).toMatchObject({ ok: false, status: 403 });
    expect(await signIn.start("not an email")).toMatchObject({ ok: false, status: 400 });
    expect(sent).toHaveLength(0);
    expect(await signIn.start("Her@Example.test")).toEqual({ ok: true });
    const first = code();
    expect(await signIn.verify("her@example.test", "12")).toMatchObject({ ok: false, status: 400 });
    expect(await signIn.verify("her@example.test", first)).toMatchObject({ ok: true, email: "her@example.test", scopes: ["admin", "client"] });
    expect(await signIn.verify("her@example.test", first)).toMatchObject({ ok: false, status: 401 });
    expect(await signIn.start("someone@team.test")).toEqual({ ok: true });
    expect(await signIn.verify("someone@team.test", code())).toMatchObject({ ok: true, scopes: ["client"] });
  });
  it("does not use a retired cloud URL when SMTP is absent", async () => {
    const signIn = createEmailSignIn({ allow: { admins: ["a@b.test"], members: [] }, env: { AI_BOT_CONTROL_PLANE_URL: "https://must-not-be-used.invalid" } });
    expect(signIn.enabled()).toBe(false);
    expect(await signIn.start("a@b.test")).toMatchObject({ ok: false, status: 502 });
    expect(await signIn.verify("a@b.test", "12345678")).toMatchObject({ ok: false, status: 502 });
    expect(createEmailSignIn({ allow: { admins: [], members: [] }, env: {} }).enabled()).toBe(false);
  });
});
