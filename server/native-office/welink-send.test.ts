import { mkdtempSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { afterEach, expect, test } from "vitest";
import { welinkConfirmation } from "../drivers/chat-mcp-tools.ts";
import { WelinkSends } from "./welink-send.ts";
import { welinkSendFields } from "../../shared/welink-send.ts";
import { removeTempDir } from "../testing/cleanup.ts";

const owner = { botId: "b", threadId: "t", turnId: "turn", interactive: true };
const input = { service: "im", subcommand: "send-to-user", args: ["--receiver", "peer", "--text", "private message"] };
const clean: Array<() => void> = [];
afterEach(() => { for (const fn of clean.splice(0).reverse()) fn(); });

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "im-receipt-"));
  clean.push(() => removeTempDir(dir));
  const db = new WelinkSends(dir);
  clean.push(() => db.close());
  const state = { current: "owner", output: '{"code":0,"raw":"private response"}', fail: false, switch: false, permit: true, history: "[]", writes: 0, reads: 0 };
  const ctx = { binding: { account: "owner", executable: "fixture" }, allowed: () => state.permit,
    runner: { async run(args: string[]) {
      if (args[0] === "auth") return "UID: " + state.current + "\nUser Token: valid";
      if (args[1] === "query-history-message") { state.reads++; expect(args.slice(2,4)).toEqual(["--user-account", "peer"]); return state.history; }
      state.writes++;
      if (state.fail) throw new DOMException("uncertain", "TimeoutError");
      if (state.switch) state.current = "another";
      return state.output;
    } } };
  const signal = new AbortController().signal;
  const submit = async (id = "wim-a", ledger = db) => JSON.parse((await ledger.submit(ctx, owner, id, input, signal)).content[0]!.text);
  const check = () => db.receipt(ctx, owner, "wim-a", input, true, signal);
  return { state, db, dir, submit, check, ctx, signal };
}

test("one attempt per turn and target even across concurrent confirmations and restart, with no raw content", async () => {
  const f = fixture();
  const [initial, duplicate] = await Promise.all([f.submit(), f.submit("wim-b")]);
  expect(initial).toMatchObject({ outcome: "cli_reported_success", retryable: false });
  expect(duplicate).toMatchObject({ outcome: "not_started", duplicate: true });
  expect(JSON.stringify(initial)).not.toContain("private response");
  const second = new WelinkSends(f.dir);
  try { expect(await f.submit("wim-a", second)).toMatchObject({ operationId: initial.operationId, duplicate: true }); }
  finally { second.close(); }
  expect(f.state.writes).toBe(1);
  expect(readFileSync(join(f.dir, "native-office", "welink-sends.sqlite"), "utf8")).not.toMatch(/private message|private response|owner|peer/);
  expect(await f.check()).toMatchObject({ state: "cli_reported_success" });
  expect(f.state.reads).toBe(0);
});
test("a persisted attempt without a final receipt is unknown to a fresh instance and cannot be replayed", async () => {
  const f = fixture();
  const first = f.submit();
  const next = new WelinkSends(f.dir);
  try {
    expect(await f.submit("wim-a", next)).toMatchObject({ outcome: "unknown", duplicate: true });
    await first;
    expect(f.state.writes).toBe(1);
  } finally { next.close(); }
});
test.each([['{"success":false}', "rejected"], ['{"code":403}', "rejected"], ['{"resultCode":"200"}', "cli_reported_success"],
  ['{"code":0,"resultCode":403}', "unknown"], ["OK", "unknown"], ['{"code":null}', "unknown"]])("classifies %s", async (raw, expected) => {
  const f = fixture(); f.state.output = raw;
  expect((await f.submit()).outcome).toBe(expected);
});
test("switch before and after submission have different outcomes", async () => {
  const f = fixture(); f.state.current = "other";
  expect((await f.submit()).outcome).toBe("not_started"); expect(f.state.writes).toBe(0);
  const post = fixture(); post.state.switch = true;
  expect((await post.submit()).outcome).toBe("unknown");
  expect((await post.check())?.observation).toBe("unavailable"); expect(post.state.reads).toBe(0);
});
test("unknown persists through checks, ignores unrelated senders and old matches, and revalidates access", async () => {
  const f = fixture(); f.state.fail = true;
  expect((await f.submit()).outcome).toBe("unknown");
  const msg = { msgId: "123", sender: "owner", content: "private message", serverSendTime: Date.now() };
  f.state.history = JSON.stringify([{ ...msg, sender: "another" }, { ...msg, msgId: "1", serverSendTime: 1 }]);
  expect(await f.check()).toMatchObject({ state: "unknown", observation: "missing" });
  f.state.history = JSON.stringify([msg]);
  expect(await f.check()).toMatchObject({ state: "unknown", observation: "matched" });
  expect(await f.db.receipt(f.ctx, { ...owner, botId: "other" }, "wim-a", input, true, f.signal)).toBeUndefined();
  expect(await f.db.receipt(f.ctx, owner, "wim-a", { ...input, args: ["--receiver", "other", "--text", "private message"] }, true, f.signal)).toBeUndefined();
  f.state.permit = false;
  expect(await f.check()).toBeUndefined();
  expect(f.state.reads).toBe(2); expect(f.state.writes).toBe(1);
});
test("confirmation preserves long text and refuses a redacted preview", () => {
  const message = { ...input, args: ["--receiver", "peer", "--text", "长".repeat(7000)] };
  expect(JSON.parse(welinkConfirmation(message, text => text))).toEqual(message);
  expect(() => welinkConfirmation(input, text => text.replace("private", "[redacted]"))).toThrow("Nothing sent");
});
test("validates the exact IM target and refuses ambiguous or hidden flags", () => {
  expect(welinkSendFields({ ...input, args: ["--text=hi", "--receiver=peer"] })).toEqual({ recipient: "peer", text: "hi", group: false });
  for (const args of [["--text", "hi"], [...input.args, "--receiver", "other"], [...input.args, "--env", "pro"], ["--text", "hi", "--group-id", "123"]]) expect(welinkSendFields({ ...input, args })).toBeUndefined();
});
