import test from "node:test";
import assert from "node:assert/strict";
import { meetingGuest } from "../huawei-desktop/meeting.mjs";

// This local policy fixture consumes normalized events, not Tencent SDK or webhook payloads.
function transcript(grant) {
  if (!grant.consent || !grant.oauthCreator || !grant.entitled || !grant.account || !grant.meeting) throw Error("No grant");
  const seen = new Set();
  return {
    receive(event) {
      if (!grant.consent || !event.verified || event.account !== grant.account ||
          event.meeting !== grant.meeting || !event.final || !event.id || seen.has(event.id)) return;
      seen.add(event.id);
      return event.text;
    },
    stop() { grant.consent = false; seen.clear(); },
  };
}

test("separate transcript grant, verified final sentences, deduplication and revocation", () => {
  const grant = { consent: true, oauthCreator: true, entitled: true, account: "A", meeting: "one" };
  for (const key of Object.keys(grant)) assert.throws(() => transcript({ ...grant, [key]: undefined }));
  const stream = transcript(grant);
  const line = { verified: true, account: "A", meeting: "one", final: true, id: "1", text: "sample" };
  for (const patch of [{ verified: false }, { final: false }, { account: "B" }, { meeting: "two" }])
    assert.equal(stream.receive({ ...line, ...patch }), undefined);
  assert.equal(stream.receive(line), "sample");
  assert.equal(stream.receive(line), undefined);
  stream.stop();
  assert.equal(stream.receive({ ...line, id: "2" }), undefined);
});

function participant(confirmed) {
  if (!confirmed) throw Error("Consent required");
  const callbacks = {};
  const bot = meetingGuest({
    setOnConfInfoNotifyCB: cb => { callbacks.identity = cb; },
    setOnConfStateChangedCB: cb => { callbacks.state = cb; },
    joinConfById(options, cb) {
      assert.equal(options.isMicOn, false);
      assert.equal(options.isCameraOn, false);
      assert.equal(options.isSpeakerOff, true);
      assert.equal(options.isStopConflictConf, false);
      cb(0);
    },
    leaveConf: cb => cb(0),
  }, { confId: "one", nickName: "AI Bot", corpTrustAppId: "simulation" });
  return { bot, callbacks };
}

test("guest requires consent, matching meeting and independent state confirmation", () => {
  assert.throws(() => participant(false));
  const { bot, callbacks } = participant(true);
  assert.equal(bot.status(), "joining");
  callbacks.state({ state: 1 });
  assert.equal(bot.status(), "joining");
  callbacks.identity({ confId: "one" });
  assert.equal(bot.status(), "joined");
  bot.leave();
  assert.equal(bot.status(), "leaving");
  callbacks.state({ state: 0 });
  assert.equal(bot.status(), "left");
});

test("wrong meeting or timeout never authorizes guest control", () => {
  for (const timeout of [true, false]) {
    const { bot, callbacks } = participant(true);
    if (timeout) bot.expire();
    else callbacks.identity({ confId: "two" });
    callbacks.state({ state: 1 });
    callbacks.identity({ confId: "one" });
    assert.equal(bot.status(), "unverified");
    assert.throws(() => bot.leave());
  }
});
