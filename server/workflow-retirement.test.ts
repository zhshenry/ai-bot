import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { removeTempDir } from "./testing/cleanup.ts";

let home: string;
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "aibot-workflow-retirement-"));
  vi.stubEnv("AI_BOT_DATA_DIR", home);
  vi.resetModules();
});
afterEach(async () => { vi.unstubAllEnvs(); await removeTempDir(home); });

const md = (name: string) => `---\nname: ${name}\ndescription: Writes a weekly report.\n---\n\n# Weekly report\n\nFollow the requested report format.\n`;

it("keeps legacy private workflows on disk while excluding them from skills, prompts and native links", async () => {
  const skills = await import("./skills.ts");
  const { workspaceDir } = await import("./workspace.ts");
  const bot = "workflow-retirement";
  const manifest = Object.fromEntries(["ordinary", "old-flow"].map(name => {
    const directory = join(workspaceDir(bot), "skills", name);
    mkdirSync(directory, { recursive: true });
    const content = md(name); writeFileSync(join(directory, "SKILL.md"), content);
    return [name, { description: "Weekly report", enabled: true, source: name === "ordinary" ? "learn:conversation" : "skill-burger:workflow-retirement",
      sha256: createHash("sha256").update(content).digest("hex"), importedAt: "2026-12-01T00:00:00.000Z", warnings: [], skippedFiles: [] }];
  }));
  const state = join(home, "skill-state", bot); mkdirSync(state, { recursive: true });
  const file = join(state, "skills.json"); writeFileSync(file, JSON.stringify(manifest));
  const before = readFileSync(file, "utf8");
  expect(skills.listSkills(bot).map(skill => skill.name)).toEqual(["ordinary"]);
  expect(skills.readSkillFile(bot, "old-flow")).toBeNull();
  expect(skills.enabledSkillFile(bot, "old-flow")).toBeNull();
  expect(skills.skillsSystemPrompt(bot)).toContain("ordinary");
  expect(skills.skillsSystemPrompt(bot)).not.toContain("old-flow");
  expect(skills.ownSkillLinks(bot).has("old-flow")).toBe(false);
  expect(readFileSync(file, "utf8")).toBe(before);
  expect(readFileSync(join(workspaceDir(bot), "skills", "old-flow", "SKILL.md"), "utf8")).toBe(md("old-flow"));
});

it("does not offer or load legacy shared workflows even when assigned to every Bot", async () => {
  const library = await import("./skill-library.ts");
  const root = library.skillsLibraryRoot();
  for (const name of ["ordinary", "old-flow"]) {
    const saved = library.installLibrarySkill({ name, instructions: md(name), source: name === "ordinary" ? "conversation" : "skill-burger:scout", reviewState: "approved", root });
    expect(saved).not.toHaveProperty("error");
    library.setLibrarySkillEveryBot(name, true, root);
  }
  const index = library.readSkillLibraryIndex(root);
  expect(library.listLibrarySkills(root).map(skill => skill.name)).toEqual(["ordinary"]);
  expect(library.librarySkillsForBot("scout", new Set(["old-flow"]), new Set()).map(skill => skill.name)).toEqual(["ordinary"]);
  expect(library.readLibrarySkillFile("old-flow", root)).toBeNull();
  expect(library.readLibrarySkillFile("ordinary", root)).toBe(md("ordinary"));
  expect(library.readSkillLibraryIndex(root)).toEqual(index);
});

it("keeps ordinary skill tools and omits workflow tools even with a legacy enable flag", async () => {
  const { availableTools } = await import("./drivers/agents-catalog.ts");
  const { catalogProfileFromEnv } = await import("./drivers/agents-catalog-profile.ts");
  const names = availableTools(catalogProfileFromEnv({ AI_BOT_SKILL_AUTHORING_ENABLED: "1", AI_BOT_SKILL_BURGER: "1" })).map(tool => tool.name);
  expect(names).toContain("skill_manage"); expect(names).toContain("skills_list");
  expect(names).not.toContain("run_workflow"); expect(names).not.toContain("workflow_edit");
});
