import type { JsonObject, JsonValue } from "./schema.ts";

export function withoutRemovedServices(value: JsonObject): JsonObject;
export function withoutRemovedServices(value: JsonValue): JsonValue;
export function withoutRemovedServices(value: JsonValue): JsonValue {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const result = { ...value };
  for (const key of ["composio", "postiz", "treg"]) delete result[key];
  delete result.cacheKeepWarm;
  delete result.newBots;
  if (result.features && typeof result.features === "object" && !Array.isArray(result.features)) {
    const features = { ...result.features };
    delete features.phonePush;
    delete features.usbPhoneTakeover;
    delete features.skillBurger;
    result.features = features;
  }
  if (result.decider && typeof result.decider === "object" && !Array.isArray(result.decider)) {
    const source = result.decider;
    const next = Object.fromEntries(Object.entries(source).filter(([field]) => ["enabled", "provider", "key", "model", "baseUrl", "jobs"].includes(field)));
    if ((typeof next.provider === "string" && next.provider !== "jev" && next.provider !== "off")
      || (next.provider === undefined && typeof next.key === "string" && next.key.trim())) {
      next.provider = "off";
      next.enabled = false;
      for (const key of ["key", "model", "baseUrl"]) delete next[key];
    }
    if (next.jobs && typeof next.jobs === "object" && !Array.isArray(next.jobs)) next.jobs = Object.fromEntries(Object.entries(next.jobs).filter(([job]) => job === "roomRouting"));
    result.decider = next;
  }
  const speech = result.tts;
  if (speech && typeof speech === "object" && !Array.isArray(speech)) {
    const next = { ...speech };
    for (const key of ["key", "fishKey", "fishModel", "hearWith", "hearLanguage"]) delete next[key];
    if (next.provider === "fish" || next.provider === "elevenlabs") {
      next.provider = "none";
      delete next.voice;
      delete next.everyReply;
    }
    result.tts = next;
  }
  const live = result.live;
  if (live && typeof live === "object" && !Array.isArray(live)) {
    const next = { ...live };
    for (const key of ["fishAgentId", "fishAgentFor", "fishAgentLanguage", "elevenlabsAgentId", "elevenlabsAgentFor"]) delete next[key];
    if (next.provider === "fish" || next.provider === "elevenlabs") {
      next.provider = "off";
      delete next.key;
      delete next.keyFor;
    }
    result.live = next;
  }
  const images = result.imageGen;
  if (images && typeof images === "object" && !Array.isArray(images)) {
    const next = { ...images };
    for (const key of ["primary", "fallback"]) {
      const slot = next[key];
      if (slot && typeof slot === "object" && !Array.isArray(slot) && slot.provider === "higgsfield") {
        if (key === "primary") { next.primary = { provider: "none", model: "" }; delete next.fallback; }
        else delete next.fallback;
      }
    }
    result.imageGen = next;
  }
  return result;
}
