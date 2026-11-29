import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadBundledSkills, selectBundledSkills } from "./skill-library.ts";

describe("AI Bot product guide", () => {
  const skills = loadBundledSkills(join(process.cwd(), "skills"));
  const guide = skills.find((skill) => skill.manifest.id === "ai-bot-docs")?.instructions ?? "";
  const ids = (text: string) => selectBundledSkills(text, [], skills).map((skill) => skill.manifest.id);

  it("covers current Chinese and English product questions", () => {
    for (const text of ["解释 AI Bot 的模型连接设置", "AI Bot 设置里记忆开关是什么意思", "本机 AI 应用怎么连接", "执行记录在哪里", "资料库里保存什么", "数据目录在哪", "AI Bot 手机配对怎么用", "How do I pair my phone again?", "Where is the AI Bot data folder?", "explain AI Bot settings", "what is the approval level for one bot"]) {
      expect(ids(text), text).toContain("ai-bot-docs");
    }
    for (const text of ["summarize this email", "chart our signups by month", "Build a bot settings form for my Discord bot", "copy the report to my second computer", "How do I add a page break in Word?"]) {
      expect(ids(text), text).not.toContain("ai-bot-docs");
    }
  });

  it("describes Pi, native applications and the continuous main chat", () => {
    for (const current of ["Pi Agent", "API connection", "run_cli", "本机 AI 应用", "one continuous main chat", "Start fresh", "~/.aibot/", "OMB_DATA_DIR", "AI_BOT_DATA_DIR", "ONOBOT_DATA_DIR"]) expect(guide).toContain(current);
    expect(guide).not.toContain("~/.openmausbot");
    expect(guide).not.toContain("composio.md");
    expect(guide).not.toContain("provider's own permission mode");
  });

  it("distinguishes retired remote pairing from authorized USB control", () => {
    expect(guide).toContain("Remote phone/tablet pairing is unavailable");
    expect(guide).toContain("Authorized USB Android control");
    expect(guide).not.toContain("MausBot Relay");
  });

  it("uses existing documentation and avoids exposing keys or editing live records", () => {
    const pages = [...guide.matchAll(/`(docs\/[a-z0-9/-]+\.md)`/g)].map((match) => match[1]);
    expect(pages.length).toBeGreaterThan(5);
    for (const page of pages) expect(existsSync(join(process.cwd(), page)), page).toBe(true);
    for (const rule of ["app_settings", "never quote a key back", "owning tools or API", "running app wins", "secure forms"]) expect(guide).toContain(rule);
    expect(guide.split("\n").length).toBeLessThanOrEqual(110);
  });
});
