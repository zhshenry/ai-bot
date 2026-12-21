import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FeedbackService } from "./feedback-service.mjs";
import { FeedbackWelink } from "./feedback-welink.mjs";
import { formatIssue, redact } from "../scripts/feedback-receiver/payload.mjs";
import { feedbackChannel } from "./feedback-ipc.mjs";
import { redactFeedback, feedbackSummary } from "../shared/feedback.mjs";
import { createReceiver } from "../scripts/feedback-receiver/server.mjs";
import { freePort } from "../scripts/release/desktop-verification.mjs";

const fixture = t => { const directory = mkdtempSync(join(tmpdir(), "ai-bot-feedback-")); t.after(() => rmSync(directory, { recursive: true, force: true })); return directory; };
test("preview is AI Bot scoped, redacts credentials and includes only bounded allowlisted diagnostics", t => {
  const service = new FeedbackService(fixture(t), "ai_bot", "0.1.0");
  service.record({ stage: "island", status: "failed", token: "not allowed", text: "chat body", selectedItemIds: ["real-id"], targetId: "real-id" });
  const record = service.prepare("password=secretValue user@example.com C:\\Users\\private\\file.txt", "settings/app");
  assert.equal(record.payload.product, "ai_bot");
  const json = service.payload(record.payload.feedbackId);
  assert.doesNotMatch(json, /secretValue|user@example|Users\\\\private|chat body|real-id/);
  assert.equal(record.payload.diagnostics.events.at(-1).selectedItemIds[0], record.payload.diagnostics.events.at(-1).targetId);
  assert.match(feedbackSummary(record.payload, "maintainer"), /^AI Bot/);
  assert.match(redactFeedback("Authorization: Bearer hidden"), /removed/);
});
test("a failed public response retains the UUID; retry first checks the existing receipt without duplicate POST", async t => {
  const calls = []; let id;
  const service = new FeedbackService(fixture(t), "ai_bot", "0.1.0", async (url, options) => {
    calls.push([url, options.method ?? "GET"]);
    if (calls.length === 1) throw new Error("network dropped after write");
    return Response.json({ feedbackId: id, status: "submitted", progress: "received" });
  });
  const record = service.prepare("synthetic", "settings/app"); id = record.payload.feedbackId;
  assert.equal((await service.send(id)).status, "pending");
  assert.equal((await service.send(id)).status, "submitted");
  assert.deepEqual(calls.map(call => call[1]), ["POST", "GET"]);
});
test("wrong receipts and 202 are not displayed as issue creation or released fixes", async t => {
  let id, reply;
  const service = new FeedbackService(fixture(t), "ai_bot", "0.1.0", async () => Response.json(reply, { status: 202 }));
  id = service.prepare("synthetic", "settings/app").payload.feedbackId;
  reply = { feedbackId: "wrong", status: "submitted" };
  assert.ok((await service.send(id)).error);
  reply = { feedbackId: id, status: "pending" };
  const result = await service.refresh(id);
  assert.equal(result.status, "pending"); assert.equal(result.progress, undefined);
});
test("concurrent send requests coalesce and saved packages contain the exact preview", async t => {
  const directory = fixture(t); let count = 0, id;
  const service = new FeedbackService(directory, "ai_bot", "0.1.0", async () => { count++; return Response.json({ feedbackId: id, status: "submitted" }); });
  const record = service.prepare("synthetic", "settings/app"); id = record.payload.feedbackId;
  await Promise.all([service.send(id), service.send(id)]); assert.equal(count, 1);
  const packaged = await service.savePackage(id, directory, "maintainer");
  assert.deepEqual(JSON.parse(readFileSync(packaged.handoff.packagePath, "utf8")), record.payload);
});
test("intranet is based on confirmed company service reachability; manual modes remain explicit", () => {
  assert.equal(feedbackChannel("auto", { company: true, online: true }), "welink");
  assert.equal(feedbackChannel("auto", { company: false, online: true }), "online");
  assert.equal(feedbackChannel("auto", { company: false, online: false }), "unavailable");
  assert.equal(feedbackChannel("intranet", { company: false, online: false }), "welink");
  assert.equal(feedbackChannel("online", { company: true, online: true }), "online");
  assert.throws(() => feedbackChannel("not-a-mode", {}));
});
test("WeLink requires recognized authentication and explicit success JSON, not exit code zero", async () => {
  const absent = new FeedbackWelink(() => undefined); assert.ok(await absent.check());
  const untrusted = new FeedbackWelink(() => "fixture", async () => ({ code: 0, stdout: "everything looks fine", stderr: "" }));
  assert.ok(await untrusted.check()); assert.equal((await untrusted.send("maintainer", "summary")).state, "unknown");
  const adapter = new FeedbackWelink(() => "fixture", async (_exe, args) => ({ code: 0, stdout: args[0] === "auth" ? "Status: authenticated" : '{"ok":true}', stderr: "" }));
  assert.equal(await adapter.check(), undefined); assert.equal((await adapter.send("maintainer", "summary")).state, "sent");
});
test("partial or unknown WeLink delivery survives restart and is not automatically sent again", async t => {
  const directory = fixture(t), service = new FeedbackService(directory, "ai_bot", "0.1.0"); let calls = 0;
  const id = service.prepare("synthetic", "settings/app").payload.feedbackId;
  const adapter = { check: async () => undefined, send: async () => { calls++; return { state: "unknown", sentParts: 1, totalParts: 2 }; } };
  const first = await service.handoff(id, directory, "maintainer", adapter);
  assert.equal(first.status, "local"); assert.equal(first.handoff.state, "unconfirmed");
  await new FeedbackService(directory, "ai_bot", "0.1.0").handoff(id, directory, "maintainer", adapter);
  assert.equal(calls, 1);
});
test("deleting one local record keeps the others and their order after restart", async t => {
  const directory = fixture(t), service = new FeedbackService(directory, "ai_bot", "0.1.0");
  const first = service.prepare("first", "settings/app"), second = service.prepare("second", "settings/app"), third = service.prepare("third", "settings/app");
  const remaining = await service.delete(second.payload.feedbackId);
  assert.deepEqual(remaining.map(item => item.payload.feedbackId), [third.payload.feedbackId, first.payload.feedbackId]);
  assert.deepEqual(service.list().map(item => item.payload.description), ["third", "first"]);
  assert.deepEqual(new FeedbackService(directory, "ai_bot", "0.1.0").list().map(item => item.payload.feedbackId), [third.payload.feedbackId, first.payload.feedbackId]);
});
test("invalid or missing delete ids leave the history file unchanged", async t => {
  const directory = fixture(t), path = join(directory, "feedback-history.json"), service = new FeedbackService(directory, "ai_bot", "0.1.0");
  service.prepare("keep", "settings/app");
  const before = readFileSync(path, "utf8");
  await assert.rejects(() => service.delete("not-a-uuid"), /反馈编号无效/);
  await assert.rejects(() => service.delete("00000000-0000-4000-8000-000000000000"), /找不到本机反馈记录/);
  assert.equal(readFileSync(path, "utf8"), before);
  assert.equal(service.list().length, 1);
});
test("deleting a local record makes no network request and keeps exported packages", async t => {
  const directory = fixture(t); let calls = 0;
  const service = new FeedbackService(directory, "ai_bot", "0.1.0", async () => { calls++; throw new Error("network"); });
  const record = service.prepare("exported", "settings/app"), packaged = await service.savePackage(record.payload.feedbackId, directory, "maintainer");
  await service.delete(record.payload.feedbackId);
  assert.equal(calls, 0); assert.equal(service.list().length, 0);
  assert.equal(existsSync(packaged.handoff.packagePath), true);
  assert.equal(JSON.parse(readFileSync(packaged.handoff.packagePath, "utf8")).feedbackId, record.payload.feedbackId);
});
test("deleting after an in-flight send for the same id does not restore the record", async t => {
  const directory = fixture(t); let id, release, started;
  const waiting = new Promise(resolve => { started = resolve; }), gate = new Promise(resolve => { release = resolve; });
  const service = new FeedbackService(directory, "ai_bot", "0.1.0", async () => { started(); await gate; return Response.json({ feedbackId: id, status: "submitted" }); });
  id = service.prepare("in flight", "settings/app").payload.feedbackId;
  const sending = service.send(id); await waiting;
  const deleting = service.delete(id);
  release();
  assert.equal((await sending).status, "submitted");
  assert.deepEqual(await deleting, []);
  assert.equal(service.list().length, 0);
  assert.equal(new FeedbackService(directory, "ai_bot", "0.1.0").list().length, 0);
});
test("deleting one of 100 local records allows another preview to be saved", async t => {
  const service = new FeedbackService(fixture(t), "ai_bot", "0.1.0");
  const ids = Array.from({ length: 100 }, (_, index) => service.prepare("record " + index, "settings/app").payload.feedbackId);
  assert.throws(() => service.prepare("overflow", "settings/app"), /100/);
  await service.delete(ids[0]);
  assert.equal(service.list().length, 99);
  assert.equal(service.prepare("after delete", "settings/app").payload.description, "after delete");
  assert.equal(service.list().length, 100);
});
test("damaged local history is preserved rather than discarded", t => {
  const directory = fixture(t), path = join(directory, "feedback-history.json"); writeFileSync(path, "{broken");
  assert.throws(() => new FeedbackService(directory, "ai_bot", "0.1.0")); assert.equal(readFileSync(path, "utf8"), "{broken");
});
test("AI Bot's real client and local HTTP receiver preserve one UUID and create one issue", async t => {
  const directory = fixture(t); let created = 0, received;
  const receiver = createReceiver({ dbPath: join(directory, "queue.db"), github: { create: async payload => { created++; received = payload; return 123; }, find: async () => null }, rateSalt: "fixture-only-not-a-live-key", workerInterval: 0 });
  const port = await freePort(); await new Promise(resolve => receiver.server.listen(port, "127.0.0.1", resolve));
  try {
    const service = new FeedbackService(directory, "ai_bot", "0.1.0", (url, options) => fetch("http://127.0.0.1:" + port + new URL(url).pathname, options));
    const record = service.prepare("Local HTTP fixture password=doNotSend", "settings/app"), id = record.payload.feedbackId;
    await service.send(id); await receiver.pump();
    assert.equal((await service.refresh(id)).status, "submitted");
    await service.send(id); await receiver.pump();
    assert.equal(created, 1); assert.equal(received.product, "ai_bot"); assert.equal(received.feedbackId, id);
    assert.doesNotMatch(JSON.stringify(received), /doNotSend/);
  } finally { await receiver.close(); }
});

test("desktop and receiver mask identifiers and credentials consistently, including repeated processing", t => {
  const input = '故障详情 密码：secret 验证码为123456 工号=z12345678 13812345678 192.168.1.2 2001:db8::1234 https://private.example/x?ref=private Bearer key-payload @group \\n C:\\Users\\user name\\private.txt';
  const clean = redactFeedback(input);
  assert.doesNotMatch(clean, /secret|123456|138123|192\.168|db8|private|key-payload|user name/);
  assert.equal(redactFeedback(clean), clean);
  assert.equal(redact(input), clean);
  const service = new FeedbackService(fixture(t), "ai_bot", "0.2.4-rc.11");
  const record = service.prepare(input, "files");
  assert.doesNotMatch(formatIssue(record.payload).title, /故障详情/);
  assert.equal(record.payload.diagnostics.logs, undefined);
});

test("recent diagnostics include only bounded structured fields, with log categories explicitly enabled", t => {
  const service = new FeedbackService(fixture(t), "ai_bot", "test");
  const time = new Date().toISOString(), old = new Date(Date.now() - 3600000).toISOString();
  const events = [
    { stage: "connector", status: "failed/41ms", tool: "welink", errorCode: "HTTP_503", messageId: "private", time },
    { stage: "tool-call", status: "completed", tool: "private", errorCode: "private", time },
    { stage: "ai-request", status: "private", time }, { stage: "routine", status: "queued", time: old }
  ];
  const logTails = { server: { tail: `[${time}] timeout private prompt /home/name\n[${old}] crash private\nerror token` } };
  const basic = service.prepare("test", "chat", [], { events, logTails });
  assert.equal(basic.payload.diagnostics.logs, undefined);
  const record = service.prepare("test", "chat", [], { events, logTails, detailed: true });
  const info = record.payload.diagnostics;
  assert.equal(info.page, "chat");
  assert.equal(info.events.at(-2).tool, "welink");
  assert.match(info.logs, /server .* timeout/);
  assert.doesNotMatch(JSON.stringify(info), /private|queued|crash|prompt|token/);
  assert.deepEqual(JSON.parse(service.packageFile(record.payload.feedbackId).data).diagnostics, info);
  assert.match(service.summary(record.payload.feedbackId, "fixture"), /welink.*HTTP_503/);
  info.events.push({ ...events[0], status: "failed/12ms" });
  assert.match(feedbackSummary(record.payload, "fixture"), /HTTP_503 ×2/);
});

test("expiry cleanup preserves drafts, partial image delivery and uncertain WeLink files", t => {
  const service = new FeedbackService(fixture(t), "ai_bot", "test");
  for (const changes of [{}, { status: "submitted" }, { status: "submitted", attachments: [{}] }, { handoff: { fileState: "unconfirmed" } }, { handoff: { fileState: "sent" } }]) {
    service.save({ ...service.prepare("test", "chat"), createdAt: "2000-01-01T00:00:00Z", ...changes });
  }
  service.save({ ...service.prepare("new", "files"), status: "submitted" });
  assert.equal(service.clearExpired().length, 4);
  assert.ok(service.list().some(item => item.handoff?.fileState === "unconfirmed"));
  assert.ok(service.list().some(item => item.payload.description === "new"));
});
