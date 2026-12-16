import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { afterEach, expect, test } from "vitest";
import { removeTempDir } from "../testing/cleanup.ts";
import { WelinkMail, welinkMailFailure } from "./welink-mail.ts";
import { WelinkMailError } from "./welink-mail-data.ts";
import { WelinkReadBudget } from "../drivers/welink-read-budget.ts";
import type { OfficeProcessResult } from "./cli.ts";
import type { WelinkMailSource } from "./welink-mail-capabilities.ts";

const cleanups: string[] = [];
afterEach(async () => { for (const path of cleanups.splice(0)) await removeTempDir(path); });
const owner = { botId: "bot-a", threadId: "thread-a", turnId: "turn-a", interactive: true };
const receipt = (value: unknown, stderr = ""): OfficeProcessResult => ({ stdout: typeof value === "string" ? value : JSON.stringify(value), stderr, exitCode: 0, started: true, cancelled: false, timedOut: false, truncated: false });
function fixture(verified = false) {
  const root = resolve(".aibot-scratch/verify-tools"); mkdirSync(root, { recursive: true }); const dir = mkdtempSync(join(root, "mail-service-")); cleanups.push(dir);
  const rows = Array.from({ length: 45 }, (_, i) => ({ itemId: `native-${i}`, subject: `Subject ${i}`, from: { name: "Peer" }, dateTimeReceived: new Date(Date.UTC(2026, 11, 15) - i * 1000).toISOString(), isRead: false }));
  const source: WelinkMailSource = { key: "fixture-source", account: "owner", build: "fixture-build", cliVersion: "1.0.16", compatible: true, ...(verified ? { verification: { mailbox: "owner@example.test", readOnly: true, send: true, download: true, allowedRecipientDomains: ["example.test"] } } : {}) };
  const state = { now: Date.now(), allowed: true, source, repeatPage: false, changedAfter: false, output: "normal", body: "PRIVATE_MESSAGE_BODY_" + "正文".repeat(3000), calls: [] as string[][] };
  const service = new WelinkMail({ dataDir: dir, now: () => state.now, source: () => state.source, process: async (_binding, args) => {
    state.calls.push(args);
    const flag = (name: string) => args.find(arg => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
    if (state.output === "business") return receipt([], '{"code":400,"message":"PRIVATE_ERROR_SECRET"}');
    if (state.changedAfter) state.source = { ...state.source, key: "other-source" };
    if (args[1] === "folders") return receipt([{ FolderId: "native-folder", Name: "Inbox", Total: 45, Unread: 45 }]);
    if (args[1] === "list") { const offset = state.repeatPage ? 0 : Number(flag("offset")); return receipt(rows.slice(offset, offset + Number(flag("max")))); }
    if (args[1] === "get") return receipt({ ...rows.find(row => row.itemId === flag("item-id")), body: state.body, attachments: [{ attachmentId: "native-att", name: "../../a.txt", contentType: "text/plain", size: 4 }] });
    if (args[1] === "attachment") { writeFileSync(flag("path")!, "test"); return receipt("Attachment downloaded"); }
    if (args[1] === "send") return receipt(state.output === "unknown" ? "ambiguous" : "Mail sent successfully");
    throw Error("Unexpected native operation");
  } });
  const call = (name: string, args: unknown = {}, who = owner) => service.call({ executable: "fixture", account: "owner" }, name, args, who, new AbortController().signal, async () => { if (!state.allowed) throw new WelinkMailError("permission_denied"); }) as Promise<any>;
  return { dir, state, service, call };
}
test("status records live reads separately from compatibility, without polling, leaking mail or reusing another source", async () => {
  const f = fixture();
  const status = () => f.call("WELINK_MAIL_STATUS");
  expect(await status()).toMatchObject({ serviceHealth: "not-probed", capabilities: { reads: true } });
  expect(f.state.calls).toEqual([]);
  await f.call("WELINK_MAIL_LIST_MESSAGES");
  expect(await status()).toMatchObject({ serviceHealth: "available", lastRead: { operation: "list", stdoutJson: true, exitCode: 0, at: f.state.now } });
  f.state.now += 6 * 60_000;
  await f.call("WELINK_MAIL_LIST_MESSAGES");
  expect((await status()).serviceHealth).toBe("stale");
  expect(f.state.calls).toHaveLength(1);
  f.state.output = "business";
  await expect(f.call("WELINK_MAIL_LIST_MESSAGES", { refresh: true })).rejects.toThrow("business_error");
  const observed = await status();
  const reopened = new WelinkMail({ dataDir: f.dir, now: () => f.state.now, source: () => f.state.source });
  expect(await reopened.call({ executable: "fixture", account: "owner" }, "WELINK_MAIL_STATUS", {}, owner, new AbortController().signal, async () => {})).toMatchObject({
    lastRead: { code: "business_error", lastSuccessAt: f.state.now - 360_000, lastFailureAt: f.state.now },
  });
  expect(observed).toMatchObject({ serviceHealth: "read_failed", lastRead: { code: "business_error", stderr: "other" } });
  expect(JSON.stringify(observed)).not.toMatch(/PRIVATE_ERROR_SECRET|Subject 1|native-0/);
  f.state.source.key = "another";
  expect((await status()).serviceHealth).toBe("not-probed");
});
test("network failure can recover once, while retry warnings, final throttling and unknown diagnostics do not cause replays", async () => {
  const f = fixture();
  let calls = 0;
  const warn = "[WARN] Rate limited (HTTP 429), retry 1/3 after 1000ms";
  const queue = [{ ...receipt("", "ECONNRESET"), exitCode: 1 }, receipt([], warn), receipt({ code: 429 }), receipt([], "unknown")];
  const service = new WelinkMail({ dataDir: f.dir, source: () => f.state.source, process: async () => queue[calls++]! });
  const call = (tool: string) => service.call({ executable: "fixture", account: "owner" }, tool, {}, owner, new AbortController().signal, async () => {});
  await expect(call("WELINK_MAIL_LIST_MESSAGES")).resolves.toMatchObject({ items: [] });
  expect(calls).toBe(2);
  expect(await call("WELINK_MAIL_STATUS")).toMatchObject({ serviceHealth: "available", lastRead: { retried: true, stderr: "rate_limit_retry" } });
  await expect(call("WELINK_MAIL_LIST_FOLDERS")).rejects.toThrow("rate_limited");
  expect(calls).toBe(3);
  await expect(call("WELINK_MAIL_LIST_FOLDERS")).rejects.toThrow("unsupported_diagnostics");
  expect(calls).toBe(4);
  expect(await call("WELINK_MAIL_STATUS")).toMatchObject({ serviceHealth: "unsupported_response" });
});
test("manual reads disclose unknown mailbox semantics while background and writes stay gated", async () => {
  const f = fixture();
  expect(await f.call("WELINK_MAIL_STATUS")).toMatchObject({ mailboxVerified: false, capabilities: { send: false, attachmentDownload: false } });
  const first = await f.call("WELINK_MAIL_LIST_MESSAGES"); expect(first.items).toHaveLength(20); expect(first.mailboxVerified).toBe(false);
  await expect(f.call("WELINK_MAIL_LIST_MESSAGES", {}, { ...owner, interactive: false })).rejects.toThrow("background_unverified");
  await expect(f.call("WELINK_MAIL_SEND_MESSAGE", { to: ["a@example.test"], subject: "S", text: "B" })).rejects.toThrow("mailbox_unverified");
  expect(f.state.calls.every(args => args[1] === "list")).toBe(true);
});
test("all observed previews can be paged without claiming a server snapshot", async () => {
  const f = fixture(), first = await f.call("WELINK_MAIL_LIST_MESSAGES"), second = await f.call("WELINK_MAIL_LIST_MESSAGES", { cursor: first.nextCursor }), third = await f.call("WELINK_MAIL_LIST_MESSAGES", { cursor: second.nextCursor });
  expect(new Set([...first.items, ...second.items, ...third.items].map(row => row.id)).size).toBe(45);
  expect(third).toMatchObject({ nextCursor: null, coverage: { complete: false, reachedEnd: true, consistentSnapshot: false } });
  expect(f.state.calls.every(args => !args.some(arg => arg.startsWith("--format")))).toBe(true);
  await expect(f.call("WELINK_MAIL_LIST_MESSAGES", { cursor: first.nextCursor, subject: "Changed" })).rejects.toThrow("query_changed");
});
test("the legacy standalone attachment filter uses the same structured query", async () => {
  const f = fixture();
  expect(await f.call("WELINK_READ", { service: "mail", subcommand: "list", args: ["--has-attachments", "--max", "10"] })).toMatchObject({ kind: "welink-mail-messages" });
  expect(f.state.calls[0]).toContain("--has-attachments");
});
test("repeated page detection stops instead of looping on offset", async () => {
  const f = fixture(); f.state.repeatPage = true;
  const first = await f.call("WELINK_MAIL_LIST_MESSAGES"), second = await f.call("WELINK_MAIL_LIST_MESSAGES", { cursor: first.nextCursor });
  expect(second).toMatchObject({ items: [], nextCursor: null, coverage: { complete: false, reason: "repeated-page" } });
});
test("the same question deduplicates previews across cached and refreshed queries and can resume a clipped page", async () => {
  const f = fixture(), budget = new WelinkReadBudget(() => 20_000);
  const run = (args: Record<string, unknown>) => budget.run("welink-owner", "WELINK_MAIL_LIST_MESSAGES", args, new AbortController().signal, async () => ({ ok: true, text: JSON.stringify(await f.call("WELINK_MAIL_LIST_MESSAGES", args)) }));
  const first = JSON.parse((await run({})).text), repeated = JSON.parse((await run({ refresh: true })).text);
  expect(first.items.length).toBeGreaterThan(0); expect(repeated.unchanged).toHaveLength(first.items.length);
  expect(new Set([...first.items, ...repeated.items].map(item => item.id)).size).toBe(20);
  const tiny = new WelinkReadBudget(() => 1200), clipped = JSON.parse((await tiny.run("owner", "WELINK_MAIL_LIST_MESSAGES", {}, new AbortController().signal, async () => ({ ok: true, text: JSON.stringify(await f.call("WELINK_MAIL_LIST_MESSAGES")) }))).text);
  expect(clipped.coverage).toMatchObject({ complete: false, reason: "reading-budget" });
  expect(clipped.nextCursor).toBeTruthy();
  const continued = await f.call("WELINK_MAIL_LIST_MESSAGES", { cursor: clipped.nextCursor });
  expect(continued.items[0].id).toBe(first.items[clipped.items.length].id);
});
test("mail keeps the single-result 8000-character limit while preserving complete entries and resume", async () => {
  const f = fixture(), budget = new WelinkReadBudget(() => 100_000);
  const value = await f.call("WELINK_MAIL_LIST_MESSAGES", { limit: 50 });
  for (const item of value.items) { item.subject = "s".repeat(200); item.preview = "p".repeat(200); item.from = "f".repeat(200); }
  const result = await budget.run("scope", "WELINK_MAIL_LIST_MESSAGES", {}, new AbortController().signal, async () => ({ ok: true, text: JSON.stringify(value) }));
  const page = JSON.parse(result.text);
  expect(result.text.length).toBeLessThanOrEqual(8000); expect(page.items.length).toBeGreaterThan(0); expect(page.items.length).toBeLessThan(45);
  expect(page.items.every((item: { preview: string }) => item.preview.length === 200)).toBe(true);
  const next = await f.call("WELINK_MAIL_LIST_MESSAGES", { limit: 50, cursor: page.nextCursor });
  expect(next.items[0].id).toBe(value.items[page.items.length].id);
});
test("large mail metadata is explicitly omitted without displacing the body segment", async () => {
  const budget = new WelinkReadBudget(() => 100_000), value = { kind: "welink-mail-message", id: "ref", version: "1", offset: 0, text: "body".repeat(750), to: Array.from({ length: 20 }, () => "r".repeat(1000)), attachments: Array.from({ length: 20 }, () => ({ name: "a".repeat(200) })), coverage: { complete: true } };
  const result = await budget.run("scope", "WELINK_MAIL_GET_MESSAGE", {}, new AbortController().signal, async () => ({ ok: true, text: JSON.stringify(value) }));
  const message = JSON.parse(result.text);
  expect(result.text.length).toBeLessThanOrEqual(8000); expect(message.text).toBe(value.text); expect(message.omittedRecipients).toBeGreaterThan(0); expect(message.coverage.complete).toBe(false);
});
test("body text is segmented and a different Bot or expired reference cannot read it", async () => {
  const f = fixture(), page = await f.call("WELINK_MAIL_LIST_MESSAGES"), ref = page.items[0].ref;
  const a = await f.call("WELINK_MAIL_GET_MESSAGE", { ref }), b = await f.call("WELINK_MAIL_GET_MESSAGE", { ref, offset: a.nextOffset }), c = await f.call("WELINK_MAIL_GET_MESSAGE", { ref, offset: b.nextOffset });
  expect(a.text + b.text + c.text).toBe("PRIVATE_MESSAGE_BODY_" + "正文".repeat(3000));
  expect(c.nextOffset).toBeNull(); expect(JSON.stringify(a)).not.toContain("native-att");
  await expect(f.call("WELINK_MAIL_GET_MESSAGE", { ref }, { ...owner, botId: "bot-b" })).rejects.toThrow("reference_expired");
  f.state.now += 11 * 60_000;
  await expect(f.call("WELINK_MAIL_GET_MESSAGE", { ref })).rejects.toThrow("reference_expired");
});
test("explicit refresh reopens body content when list metadata has no native content version", async () => {
  const f = fixture(), page = await f.call("WELINK_MAIL_LIST_MESSAGES"), ref = page.items[0].ref;
  const first = await f.call("WELINK_MAIL_GET_MESSAGE", { ref });
  f.state.body = "Changed fixture body";
  const fresh = await f.call("WELINK_MAIL_LIST_MESSAGES", { refresh: true });
  expect(fresh.items[0]).toMatchObject({ ref, bodyVersionVerified: false });
  const next = await f.call("WELINK_MAIL_GET_MESSAGE", { ref });
  expect(next.text).toBe("Changed fixture body"); expect(next.version).not.toBe(first.version);
});
test.each([ { subcommand: "list", args: ["--format", "json"] }, { subcommand: "list", args: ["--offset", "20"] }, { subcommand: "delete", args: [] }, { subcommand: "attachment", args: ["--path", "C:/outside"] } ])("unsafe or unsupported legacy mail arguments run no native command", async args => {
  const f = fixture(true);
  await expect(f.call("WELINK_WRITE", { service: "mail", ...args })).rejects.toThrow();
  expect(f.state.calls).toHaveLength(0);
});
test("legacy reads use the same preview and reference pipeline", async () => {
  const f = fixture(), page = await f.call("WELINK_READ", { service: "mail", subcommand: "list", args: ["--max", "10"] });
  expect(page.kind).toBe("welink-mail-messages"); expect(page.items).toHaveLength(10);
  expect(await f.call("WELINK_READ", { service: "mail", subcommand: "get", args: ["--item-id", page.items[0].ref] })).toMatchObject({ kind: "welink-mail-message", offset: 0 });
});
test("business errors at exit zero and mid-read connection changes expose no private body", async () => {
  const f = fixture(); f.state.output = "business";
  try { await f.call("WELINK_MAIL_LIST_MESSAGES"); throw Error("Expected error"); } catch (error) { expect(welinkMailFailure(error).content[0].text).not.toContain("PRIVATE_ERROR_SECRET"); expect(error).toMatchObject({ code: "business_error" }); }
  f.state.output = "normal"; f.state.changedAfter = true;
  await expect(f.call("WELINK_MAIL_LIST_MESSAGES")).rejects.toThrow("source_changed");
});
test("revocation after submission retains unknown audit state without returning a private operation", async () => {
  const f = fixture(true); f.state.changedAfter = true;
  await expect(f.call("WELINK_MAIL_SEND_MESSAGE", { to: ["a@example.test"], subject: "S", text: "B" })).rejects.toMatchObject({ code: "source_changed", outcome: "unknown" });
  expect(f.state.calls.filter(args => args[1] === "send")).toHaveLength(1);
});
test("an expired read retries once only after a verified credential recovery", async () => {
  const base = fixture(); let calls = 0, version = 0;
  const service = new WelinkMail({ dataDir: base.dir, source: () => base.state.source, process: async () => { calls++; version++; return calls === 1 ? receipt({ code: 401, message: "token expired" }) : receipt([]); } });
  const invoke = () => service.call({ executable: "fixture", account: "owner" }, "WELINK_MAIL_LIST_MESSAGES", {}, owner, new AbortController().signal, async () => {}, () => version);
  expect(await invoke()).toMatchObject({ items: [] }); expect(calls).toBe(2);
  calls = 0;
  const noRecovery = new WelinkMail({ dataDir: base.dir, source: () => base.state.source, process: async () => { calls++; return receipt({ code: 401, message: "token expired" }); } });
  await expect(noRecovery.call({ executable: "fixture", account: "owner" }, "WELINK_MAIL_LIST_MESSAGES", {}, owner, new AbortController().signal, async () => {}, () => 0)).rejects.toThrow("business_error");
  expect(calls).toBe(1);
});
test("a network error stops after one retry and never retries opening a body", async () => {
  const f = fixture();
  const calls: string[] = [];
  const service = new WelinkMail({ dataDir: f.dir, source: () => f.state.source, process: async (_binding, args) => {
    calls.push(args[1]!);
    return args[1] === "list" ? receipt([{ itemId: "private" }]) : { ...receipt("", "ECONNRESET"), exitCode: 1 };
  } });
  const call = (name: string, args = {}) => service.call({ executable: "fixture", account: "owner" }, name, args, owner, new AbortController().signal, async () => {});
  await expect(call("WELINK_MAIL_LIST_FOLDERS")).rejects.toThrow("connection_failed");
  const page = await call("WELINK_MAIL_LIST_MESSAGES") as { items: { ref: string }[] };
  await expect(call("WELINK_MAIL_GET_MESSAGE", { ref: page.items[0]!.ref })).rejects.toThrow("connection_failed");
  expect(calls).toEqual(["folders", "folders", "list", "get"]);
});
test("verified fixture submits once, records hashes and keeps CLI success separate from delivery", async () => {
  const f = fixture(true), args = { to: ["a@example.test"], subject: "--subject-literal", text: "--body-literal" };
  const first = await f.call("WELINK_MAIL_SEND_MESSAGE", args), second = await f.call("WELINK_MAIL_SEND_MESSAGE", args);
  expect(first).toMatchObject({ operation: { state: "cli-reported-success" }, providerMessageId: null, delivery: null, serviceAccepted: null });
  expect(second.operation.id).toBe(first.operation.id); expect(f.state.calls.filter(args => args[1] === "send")).toHaveLength(1);
  expect(f.state.calls[0]).toContain("--body=--body-literal");
  const restarted = new WelinkMail({ dataDir: f.dir, source: () => f.state.source, process: async () => { throw Error("Must not replay"); } });
  expect(await restarted.call({ executable: "fixture", account: "owner" }, "WELINK_MAIL_OPERATION_LIST", {}, owner, new AbortController().signal, async () => {})).toMatchObject({ items: [{ state: "cli-reported-success" }] });
  await expect(f.call("WELINK_MAIL_SEND_MESSAGE", { ...args, to: ["external@outside.test"] })).rejects.toThrow("external_policy_unverified");
});
test("unknown submission is not replaced by another round and its state survives restart", async () => {
  const f = fixture(true); f.state.output = "unknown"; const args = { to: ["a@example.test"], subject: "S", text: "B" };
  expect(await f.call("WELINK_MAIL_SEND_MESSAGE", args)).toMatchObject({ operation: { state: "unknown" } });
  f.state.source = { ...f.state.source, key: "upgraded-profile", build: "upgraded-build" };
  expect(await f.call("WELINK_MAIL_OPERATION_LIST")).toMatchObject({ items: [{ state: "unknown" }] });
  await expect(f.call("WELINK_MAIL_SEND_MESSAGE", args, { ...owner, turnId: "next-turn" })).rejects.toThrow("unresolved_submission");
  expect(f.state.calls.filter(args => args[1] === "send")).toHaveLength(1);
});
test("download uses a returned attachment ref and publishes only a validated managed file", async () => {
  const f = fixture(true), list = await f.call("WELINK_MAIL_LIST_MESSAGES"), message = await f.call("WELINK_MAIL_GET_MESSAGE", { ref: list.items[0].ref });
  const saved = await f.call("WELINK_MAIL_SAVE_ATTACHMENT", { ref: message.attachments[0].ref });
  expect(saved.kind).toBe("welink-mail-file"); expect(saved.path.startsWith(join(f.dir, "box-uploads", owner.botId, owner.threadId))).toBe(true);
  expect(readFileSync(saved.path, "utf8")).toBe("test"); expect(saved.automaticallyOpened).toBe(false);
  expect(existsSync(join(f.dir, "a.txt"))).toBe(false);
});
test("revocation blocks even cached reads and caller supplied owner fields are rejected", async () => {
  const f = fixture(), page = await f.call("WELINK_MAIL_LIST_MESSAGES"); f.state.allowed = false;
  await expect(f.call("WELINK_MAIL_GET_MESSAGE", { ref: page.items[0].ref })).rejects.toThrow("permission_denied");
  f.state.allowed = true;
  await expect(f.call("WELINK_MAIL_STATUS", { botId: "bot-b" })).rejects.toThrow();
});
