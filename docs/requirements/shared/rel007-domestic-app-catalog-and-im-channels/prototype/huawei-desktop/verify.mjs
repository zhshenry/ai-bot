import assert from "node:assert/strict";
import test from "node:test";
import { compareWeLink, openChat } from "./welink.mjs";
import { groupRoute, groupResponder } from "./group.mjs";
import { meetingGuest, startGuest } from "./meeting.mjs";

const options = { tenantId: "test", robotId: "assistant", botId: "bot", allowedGroups: new Set(["one", "two"]) };
const message = { tenantId: "test", robotId: "assistant", senderId: "a", senderType: "user", groupId: "one", eventId: "first", mentions: ["assistant"], text: "Hello" };
test("One Bot across members and groups, reply only to original source", () => {
  const route = groupRoute(options);
  assert.equal(route(message).botId, "bot");
  assert.equal(route(message), undefined);
  const next = route({ ...message, senderId: "b", eventId: "next" });
  assert.equal(next.botId, "bot");
  assert.equal(next.replyTo.groupId, "one");
  assert.equal(route({ ...message, groupId: "two" }).replyTo.groupId, "two");
});
test("Ignore echoes, other bots, unaddressed text, foreign tenants and groups", () => {
  const route = groupRoute(options);
  for (const changes of [{ senderId: "assistant" }, { senderType: "bot" }, { mentions: [], text: "@assistant" },
    { tenantId: "external" }, { robotId: "other" }, { groupId: "third" }]) assert.equal(route({ ...message, ...changes }), undefined);
});
function fixture() {
  const events = {};
  const control = {
    setOnConfStateChangedCB(cb) { events.state = cb; },
    setOnConfInfoNotifyCB(cb) { events.info = cb; },
    joinConfById(args, cb) { events.args = args; events.join = cb; },
    leaveConf(cb) { events.leave = cb; },
  };
  const input = { confId: "123", nickName: "AI Bot", corpTrustAppId: "fixture" };
  const guest = meetingGuest(control, input);
  return { guest, events, control, input };
}
test("Join requires success, meeting state and matching meeting number, leave awaits OFF", () => {
  const { guest, events } = fixture();
  assert.deepEqual(events.args, { confId: "123", nickName: "AI Bot", password: "", corpTrustAppId: "fixture",
    isSpeakerOff: true, isMicOn: false, isCameraOn: false, isStopConflictConf: false });
  events.join(0);
  events.state({ state: 1 });
  assert.equal(guest.status(), "joining");
  events.info({ confId: "123" });
  assert.equal(guest.status(), "joined");
  guest.leave();
  events.leave(0);
  assert.equal(guest.status(), "leaving");
  events.state({ state: 0 });
  assert.equal(guest.status(), "left");
});
test("Do not leave another meeting or trust stale ON after a rejection", () => {
  const { guest, events } = fixture();
  events.info({ confId: "other" });
  events.state({ state: 1 });
  events.join(0);
  assert.equal(guest.status(), "unverified");
  assert.throws(() => guest.leave());
  const refused = fixture();
  refused.events.join(1);
  refused.events.state({ state: 1 });
  assert.equal(refused.guest.status(), "failed");
});

test("Same URI protocol does not imply identical clients or message access", async () => {
  const row = { scheme: "HWWeLink", registered: true, executable: "WeLink.exe", uriHandler: true, singleUriArgument: true,
    version: "1", signature: "Valid", publisher: "vendor", sha256: "0".repeat(64) };
  const reference = { handlers: [row] };
  assert.equal(compareWeLink(reference, { handlers: [{ ...row, signature: "NotSigned" }] }).comparison, "unverified");
  assert.deepEqual(compareWeLink(reference, { handlers: [{ ...row, sha256: "1".repeat(64) }] }),
    { comparison: "launcher-only", samePublisher: true, sameVersion: true, sameExecutable: false });
  const target = { type: "group", id: "one" };
  assert.equal(await openChat(undefined, target), "unsupported");
  const calls = [];
  assert.equal(await openChat({ openIMChat: async args => calls.push(args) }, target), "requested");
  assert.deepEqual(calls, [{ chatID: "one", chatType: "1" }]);
});
test("Authenticated group replies are pinned and not replayed across restarts or after revocation", async () => {
  const sent = [], seen = new Set(), config = { ...options, allowedGroups: new Set(["one"]) };
  const service = {
    verify: async raw => raw.trusted ? raw.event : undefined,
    claim: async route => {
      const key = JSON.stringify(route);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    },
    ask: async input => { assert.equal(input.botId, "bot"); assert.equal(input.audience, "group"); return "Answer"; },
    send: async (...args) => { sent.push(args); throw new Error("lost"); },
  };
  const respond = groupResponder(config, service);
  const request = { trusted: true, event: { ...message, replyTo: "other" } };
  assert.equal(await respond({ ...request, trusted: false }), "ignored");
  assert.equal(await respond(request), "unverified");
  assert.equal(await groupResponder(config, service)(request), "duplicate");
  assert.deepEqual(sent, [[{ tenantId: "test", robotId: "assistant", groupId: "one", eventId: "first" }, "Answer"]]);
  const success = groupResponder(config, { ...service, send: async (route, answer) =>
    route.groupId === "one" && route.eventId === "valid" && answer === "Answer" });
  assert.equal(await success({ trusted: true, event: { ...message, eventId: "valid" } }), "accepted");
  const revoke = groupResponder(config, { ...service, ask: async () => { config.allowedGroups.clear(); return "private"; } });
  assert.equal(await revoke({ trusted: true, event: { ...message, eventId: "next" } }), "revoked");
  assert.equal(sent.length, 1);
});
test("SDK initialization is asynchronous and cannot implicitly join on failure", async () => {
  const { control, input, events } = fixture();
  const info = { exePath: "sdk", logPath: "logs", userDataPath: "fixture", appId: "sample" };
  const controller = new AbortController();
  let calls = 0;
  const host = { sdk: { init: value => value.isSupportMultiAppLogin ? 0 : 1 }, ready: Promise.resolve(2),
    control: () => { calls++; return control; }, signal: controller.signal };
  await assert.rejects(startGuest(host, info, input), /initialization failed/);
  assert.equal(calls, 0);
  const guest = await startGuest({ ...host, ready: Promise.resolve(0) }, info, input);
  assert.equal(calls, 1);
  events.join(0);
  guest.expire();
  events.info({ confId: input.confId });
  events.state({ state: 1 });
  assert.equal(guest.status(), "unverified");
  const start = startGuest({ ...host, ready: new Promise(() => {}) }, info, input);
  controller.abort();
  await assert.rejects(start);
  assert.equal(calls, 1);
});
test("Disconnected before the join acknowledgement never switches back to joined", () => {
  const { guest, events } = fixture();
  events.info({ confId: "123" });
  events.state({ state: 0 });
  events.state({ state: 1 });
  events.join(0);
  assert.equal(guest.status(), "unverified");
});
