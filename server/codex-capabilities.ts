import { createHmac, randomBytes } from "node:crypto";

type Evidence = {
  fingerprint: string;
  sourceKey: string;
  scope: string;
  task?: "ready" | "failed";
  content?: "ready" | "partial" | "empty" | "failed";
  taskRequest?: symbol;
  contentRequest?: symbol;
};
const salt = randomBytes(32);
const records = new Map<string, Map<string, Evidence>>();

export function forgetCodexEvidence(botId: string) {
  records.delete(botId);
}

export function resetCodexSource(application: string) {
  for (const bot of records.values()) bot.delete(application);
}

export function codexEvidence(botId: string, application: string, identity: unknown, settings: unknown) {
  let bot = records.get(botId);
  if (!bot) records.set(botId, bot = new Map());
  const sourceKey = createHmac("sha256", salt).update(JSON.stringify(identity)).digest("hex");
  const fingerprint = createHmac("sha256", salt).update(JSON.stringify([sourceKey, settings])).digest("hex");
  let record = bot.get(application);
  if (!record || record.fingerprint !== fingerprint) {
    record = { fingerprint, sourceKey, scope: randomBytes(48).toString("hex") };
    bot.set(application, record);
  }
  return record;
}

export function trackCodexResult<K extends "task" | "content">(record: Evidence, kind: K, current: () => boolean) {
  const key = kind === "task" ? "taskRequest" : "contentRequest";
  const request = record[key] = Symbol();
  return (outcome: NonNullable<Evidence[K]>) => {
    if (record[key] === request && current()) record[kind] = outcome;
  };
}
