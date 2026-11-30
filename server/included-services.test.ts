import { describe, expect, it } from "vitest";

import { jevEndpoint } from "./decider/jev.ts";
import { boatCredential, deciderCredential } from "./included-services.ts";

const RELAY_BOAT = "https://cloud.example.test/api/cloud/services/boat/api/box/v1";
const RELAY_VOICE = "https://cloud.example.test/api/cloud/services/voice/v1";
// A Jev base URL: the relay's one route is <this>/v1/systemone.
const RELAY_DECIDER = "https://cloud.example.test/api/cloud/services/decider";
const cloud = {
  AI_BOT_CLOUD_BOAT_URL: RELAY_BOAT,
  AI_BOT_CLOUD_BOAT_TOKEN: "box_aibot_included",
  AI_BOT_CLOUD_VOICE_URL: RELAY_VOICE,
  AI_BOT_CLOUD_VOICE_TOKEN: "aibot_voice_included",
  AI_BOT_CLOUD_DECIDER_URL: RELAY_DECIDER,
  AI_BOT_CLOUD_DECIDER_TOKEN: "aibot_decide_included",
};

describe("Boat credential", () => {
  it("falls back to the included token, sent only to the relay, when there is no own key", () => {
    expect(boatCredential(undefined, cloud)).toEqual({ token: "box_aibot_included", api: RELAY_BOAT, included: true });
    expect(boatCredential("", cloud)).toEqual({ token: "box_aibot_included", api: RELAY_BOAT, included: true });
  });

  it("uses the person's own key, sent only to Boat, whenever there is one", () => {
    expect(boatCredential("box_own", cloud)).toEqual({ token: "box_own", api: "https://boat.dev/api/v1", included: false });
    // AI_BOT_BOAT_API points own keys at a stub for dev and tests.
    expect(boatCredential("box_own", { ...cloud, AI_BOT_BOAT_API: "http://127.0.0.1:9/api/v1" }))
      .toEqual({ token: "box_own", api: "http://127.0.0.1:9/api/v1", included: false });
  });

  it("sends the included token only to the relay even when it comes back as a plain token", () => {
    expect(boatCredential("box_aibot_included", { ...cloud, AI_BOT_BOAT_API: "http://127.0.0.1:9/api/v1" }))
      .toEqual({ token: "box_aibot_included", api: RELAY_BOAT, included: true });
  });

  it("is included only when both the relay URL and the token are set", () => {
    expect(boatCredential(undefined, {})).toBeNull();
    expect(boatCredential(undefined, { AI_BOT_CLOUD_BOAT_TOKEN: "box_aibot_included" })).toBeNull();
    expect(boatCredential(undefined, { AI_BOT_CLOUD_BOAT_URL: RELAY_BOAT })).toBeNull();
    expect(boatCredential(undefined, { AI_BOT_CLOUD_BOAT_URL: `${RELAY_BOAT}/`, AI_BOT_CLOUD_BOAT_TOKEN: " box_aibot_included " }))
      .toEqual({ token: "box_aibot_included", api: RELAY_BOAT, included: true });
  });
});



describe("Jev credential", () => {
  // `api` is a Jev base URL: the backend adds /v1/systemone.
  const endpoint = (credential: ReturnType<typeof deciderCredential>) => String(jevEndpoint(credential?.api));

  it("falls back to the included token, sent only to the relay's one route, when there is no own key", () => {
    for (const own of [undefined, "", "   "]) {
      const credential = deciderCredential(own, undefined, cloud);
      expect(credential).toEqual({ token: "aibot_decide_included", api: RELAY_DECIDER, included: true });
      expect(endpoint(credential)).toBe(`${RELAY_DECIDER}/v1/systemone`);
    }
  });

  it("uses the person's own key, sent only to Jev or their own base URL", () => {
    const own = deciderCredential(" tsk_own ", undefined, cloud);
    expect(own).toEqual({ token: "tsk_own", api: "https://api.typesafe.ai", included: false });
    expect(endpoint(own)).toBe("https://api.typesafe.ai/v1/systemone");
    const local = deciderCredential("tsk_own", "http://127.0.0.1:9", cloud);
    expect(local).toEqual({ token: "tsk_own", api: "http://127.0.0.1:9", included: false });
    expect(endpoint(local)).toBe("http://127.0.0.1:9/v1/systemone");
  });

  it("sends the included token only to the relay, whatever base URL is set for own keys", () => {
    expect(deciderCredential(undefined, "http://127.0.0.1:9", cloud)).toMatchObject({ token: "aibot_decide_included", included: true });
    expect(endpoint(deciderCredential(undefined, "http://127.0.0.1:9", cloud))).toBe(`${RELAY_DECIDER}/v1/systemone`);
    expect(endpoint(deciderCredential("aibot_decide_included", undefined, cloud))).toBe(`${RELAY_DECIDER}/v1/systemone`);
  });

  it("is included only when both the relay URL and the token are set", () => {
    expect(deciderCredential(undefined, undefined, {})).toBeNull();
    expect(deciderCredential(undefined, undefined, { AI_BOT_CLOUD_DECIDER_TOKEN: "aibot_decide_included" })).toBeNull();
    expect(deciderCredential(undefined, undefined, { AI_BOT_CLOUD_DECIDER_URL: RELAY_DECIDER })).toBeNull();
    expect(deciderCredential(undefined, undefined, { AI_BOT_CLOUD_DECIDER_URL: RELAY_DECIDER, AI_BOT_CLOUD_DECIDER_TOKEN: "  " })).toBeNull();
    const slashed = deciderCredential(undefined, undefined, { AI_BOT_CLOUD_DECIDER_URL: `${RELAY_DECIDER}/`, AI_BOT_CLOUD_DECIDER_TOKEN: " aibot_decide_included " });
    expect(slashed).toEqual({ token: "aibot_decide_included", api: RELAY_DECIDER, included: true });
  });

  it("uses the relay URL as it is: the final URL is exactly <AI_BOT_CLOUD_DECIDER_URL>/v1/systemone", () => {
    for (const url of [RELAY_DECIDER, "https://relay.example.test/v1", "https://relay.example.test/a/v1/b"]) {
      const credential = deciderCredential(undefined, undefined, { AI_BOT_CLOUD_DECIDER_URL: url, AI_BOT_CLOUD_DECIDER_TOKEN: "aibot_decide_included" });
      expect(credential?.api).toBe(url);
      expect(endpoint(credential)).toBe(`${url}/v1/systemone`);
    }
  });

  it("never takes another service's relay token", () => {
    const { AI_BOT_CLOUD_DECIDER_URL: _url, AI_BOT_CLOUD_DECIDER_TOKEN: _token, ...others } = cloud;
    expect(deciderCredential(undefined, undefined, others)).toBeNull();
    expect(boatCredential(undefined, { AI_BOT_CLOUD_DECIDER_URL: RELAY_DECIDER, AI_BOT_CLOUD_DECIDER_TOKEN: "aibot_decide_included" })).toBeNull();
  });
});

