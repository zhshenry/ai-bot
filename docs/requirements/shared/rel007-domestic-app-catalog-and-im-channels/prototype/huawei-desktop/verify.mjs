import assert from "node:assert/strict";
import test from "node:test";
import { groupRoute } from "./group.mjs";
import { meetingGuest } from "./meeting.mjs";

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
  const guest = meetingGuest({
    setOnConfStateChangedCB(cb) { events.state = cb; },
    setOnConfInfoNotifyCB(cb) { events.info = cb; },
    joinConfById(args, cb) { events.args = args; events.join = cb; },
    leaveConf(cb) { events.leave = cb; },
  }, { confId: "123", nickName: "AI Bot", corpTrustAppId: "fixture" });
  return { guest, events };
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
