import { expect, it, vi } from "vitest";
import type { EmailAccount } from "../email/store.ts";
import { createLoginMailCodes } from "./login-mail-codes.ts";

const NOW = 1_700_000_000_000;
const turn = { botId: "b1", threadId: "t1", generation: "g1" };
const bot = { id: "b1", name: "Ada" };
function ask() { let clock = NOW; return { site: "acme.test", boxes: 1, askedAt: NOW, via: "email" as const, now: () => clock, sleep: async (ms: number) => { clock += ms; } }; }
it("reads only native IMAP mail from the requested site and does not reuse a typed code", async () => {
  const account = { address: "ada@acme.test" } as EmailAccount;
  const read = vi.fn(async () => ({ text: "Your code is 483920" }) as never);
  const codes = createLoginMailCodes({ imapAccounts: () => [account], imapGuard: async ({ host }) => ({ host }), run: {
    recentInbox: async () => [{ uid: 7, at: NOW + 2000, from: "no-reply@acme.test", subject: "Code" }, { uid: 8, at: NOW + 2000, from: "x@evil.test", subject: "Hello" }], readMessage: read,
  } });
  const found = await codes.find(bot, turn, ask(), () => true);
  expect(found).toMatchObject({ kind: "code", code: "483920" });
  expect(read).toHaveBeenCalledOnce();
  expect(read.mock.calls[0]![2 as never]).toMatchObject({ uid: 7, mailbox: "INBOX" });
  if (found.kind === "code") found.typed();
  expect((await codes.find(bot, turn, ask(), () => true)).kind).toBe("miss");
});
it("reports no native mailbox without offering a removed app connection", async () => {
  const codes = createLoginMailCodes({ imapAccounts: () => [], imapGuard: async ({ host }) => ({ host }) });
  expect(await codes.find(bot, turn, ask(), () => true)).toEqual({ kind: "no-mailbox" });
});
