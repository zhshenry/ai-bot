import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const retained = ["engineering", "atlas", "big4-consultant-for-bots", "ceo", "clicky", "daily-ai-news-report", "diagram-architect", "gemini", "mausbot-2", "odyeeey", "selma", "studio", "team-14", "team-15", "team-17", "team-2"];
let home: string | undefined;
afterAll(async () => {
  if (!home) return;
  const { closeMessageDb } = await import("./message-db.ts");
  closeMessageDb();
  vi.unstubAllEnvs();
  assert.equal(dirname(resolve(home)), resolve(tmpdir()));
  assert.ok(home.split(/[\\/]/).at(-1)!.startsWith("ai-bot-template-import-"));
  rmSync(home, { recursive: true, force: true });
  home = undefined;
});

async function installation() {
    home = mkdtempSync(join(tmpdir(), "ai-bot-template-import-"));
    vi.resetModules();
    for (const key of ["HOME", "USERPROFILE", "APPDATA", "LOCALAPPDATA"]) vi.stubEnv(key, home);
    for (const key of ["AI_BOT_DATA_DIR", "ONOBOT_DATA_DIR", "AI_BOT_DATA_DIR", "OGB_DATA_DIR"]) vi.stubEnv(key, join(home, "data"));
    const { Store } = await import("./store.ts");
    const { RoutineManager } = await import("./routines.ts");
    const skills = await import("./skills.ts");
    const workspace = await import("./workspace.ts");
    const sections = await import("./section-context.ts");
    const { importPackageDocument } = await import("./package-import.ts");
    const { fetchLibraryTeam } = await import("./team-library.ts");
    const selection = { instanceId: "fixture-model", model: "fixture-only" };
    const store = new Store(() => selection);
    const routines = new RoutineManager({
      file: join(home, "routines.json"), botState: (id) => store.bot(id) ? "ready" : "missing",
      goalState: () => "missing", createTask: () => null, startTurn: async () => {},
    });
    const persist = vi.fn();
    return { store, routines, skills, workspace, sections, importPackageDocument, fetchLibraryTeam, selection, persist };
}
let app: Awaited<ReturnType<typeof installation>>;
beforeAll(async () => { app = await installation(); });

describe("real imports of the 16 adapted templates", () => {
  it.each(retained)("imports roles, skills and paused schedules in a disposable home: %s", async (slug) => {
    const { store, routines, skills, workspace, sections, importPackageDocument, fetchLibraryTeam, selection, persist } = app;
    persist.mockClear();
    const document = await fetchLibraryTeam(slug);
    const result = importPackageDocument(document, { trust: "file", mode: "add" }, {
      store, routines, maxBots: 40,
      skills: { install: skills.installSkill, setEnabled: skills.setSkillEnabled },
      memory: { writeIndex: workspace.writeMemoryFile, writeTopic: workspace.writeMemoryTopic },
      mcp: { servers: () => ({}), refusal: () => undefined, persist },
      sections: { writeBrief: (section, text) => void sections.writeSectionContext(section, text) },
      images: { save: () => { throw new Error("These templates use native avatars"); } },
      defaultSelection: () => selection,
    });
    if (result.alreadyAdded) throw new Error("Expected a fresh file import");
    expect(result.bots).toHaveLength(document.package.agents.length);
    expect(result.groups).toHaveLength(document.package.rooms?.length ?? 0);
    expect(result.routines).toHaveLength(document.package.routines?.length ?? 0);
    expect(result.routines.every((routine) => !routine.enabled)).toBe(true);
    expect(persist).not.toHaveBeenCalled();
    for (const bot of result.bots) {
      expect(bot.modelSelection).toEqual(selection);
      expect(bot.connectorTools).toEqual({});
      const installed = skills.listSkills(bot.id);
      expect(installed).toHaveLength(document.package.skills?.entries.length ?? 0);
      expect(installed.every((skill) => !skill.enabled)).toBe(true);
      expect(bot.soul).toContain("持续主聊天");
    }
    const lead = document.package.team?.leader;
    expect(result.bots.filter((bot) => bot.chiefOfStaff).map((bot) => bot.name)).toEqual(lead ? document.package.agents.filter((agent) => agent.key === lead).map((agent) => agent.name) : []);
  });
});
