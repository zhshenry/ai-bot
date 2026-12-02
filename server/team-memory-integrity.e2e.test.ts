import { expect, it } from "vitest";
import { launchVerificationServer } from "../scripts/control-ai-bot.ts";
import type { TeamMemoryEntry } from "./team-memory.ts";

it("preserves account memory across sidebar group changes, rejects stale writes and searches omitted shared notes", async () => {
  const capabilityKey = "memory-integrity-fixture";
  const fixture = await launchVerificationServer({ AI_BOT_TEST_INTERNAL_CAPABILITY_KEY: capabilityKey });
  const api = async (path: string, method = "GET", body?: unknown, token?: string, status = 200): Promise<any> => {
    const response = await fetch(fixture.info.url + path, { method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(20_000) });
    const value = await response.json();
    expect(response.status, `${method} ${path}: ${JSON.stringify(value)}`).toBe(status);
    return value;
  };
  try {
    const { bot } = await api("/api/bots", "POST", { name: "Memory editor", section: "Editing" }, undefined, 201);
    const added = await api("/api/account-memory", "POST", { kind: "decision", name: "Colour", detail: "Blue", key: "project/colour" }, undefined, 201);
    const old: TeamMemoryEntry = added.entries[0];
    await api(`/api/account-memory/${old.id}`, "PATCH", { detail: "stale" }, undefined, 428);
    await api(`/api/account-memory/${old.id}`, "PATCH", { detail: "Green", expectedRevision: old.revision });
    await api(`/api/account-memory/${old.id}`, "PATCH", { detail: "Blue", expectedRevision: old.revision }, undefined, 409);
    await api(`/api/account-memory/${old.id}?revision=${old.revision}`, "DELETE", undefined, undefined, 409);
    await api("/api/sidebar-sections?section=Editing", "PATCH", { name: "Postproduction" });
    expect((await api("/api/account-memory")).entries[0].detail).toBe("Green");
    await api("/api/sidebar-sections", "POST", { name: "Editing" });
    expect((await api("/api/account-memory")).entries.find((entry: TeamMemoryEntry) => entry.id === old.id)?.detail).toBe("Green");
    await api("/api/account-memory?section=Editing", "GET", undefined, undefined, 400);
    const minted = await fetch(fixture.info.url + "/api/testing/internal-capability", { method: "POST",
      headers: { "content-type": "application/json", "x-ai-bot-test-capability": capabilityKey }, body: JSON.stringify({ botId: bot.id, threadId: bot.threadId, kind: "agents" }) });
    expect(minted.status).toBe(201);
    const { token } = await minted.json() as { token: string };
    for (let i = 0; i < 16; i++) await api("/api/account-memory", "POST", { kind: "term", name: `Note ${i}`, detail: "Background notes. ".repeat(30) }, undefined, 201);
    const page = await api("/api/account-memory");
    const omitted = page.entries.find((entry: TeamMemoryEntry) => !page.loadedIds.includes(entry.id));
    expect(omitted).toBeDefined();
    const search = await api(`/api/internal/session-search?fromBotId=${bot.id}&fromThreadId=${bot.threadId}&scope=team&q=${encodeURIComponent(omitted.name)}`, "GET", undefined, token);
    expect(search.teamHits.some((entry: TeamMemoryEntry) => entry.id === omitted.id)).toBe(true);
  } finally { await fixture.close(); }
}, 90_000);
