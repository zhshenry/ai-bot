import type { NewBotDefaults, BotSkillTemplate } from "../../shared/new-bot-defaults";
import soul from "../bot-templates/dr-eggbot/soul.md?raw";
import memory from "../bot-templates/dr-eggbot/memory.md?raw";
import design from "../bot-templates/dr-eggbot/skills/design-ai-bot.md?raw";
import ui from "../bot-templates/dr-eggbot/skills/make-bot-ui.md?raw";
import routines from "../bot-templates/dr-eggbot/skills/routine-healthcheck.md?raw";
import transcripts from "../bot-templates/dr-eggbot/skills/transcript-healthcheck.md?raw";
import { t } from "./i18n";

export const DR_EGGBOT = { name: "dr eggbot", color: "red", mascotBody: "drop" } as const;

export const DR_EGGBOT_SKILLS: readonly BotSkillTemplate[] = [
  { name: "design-ai-bot", description: "设计并创建职责明确的 AI Bot，完成后读回验证。", text: design },
  { name: "make-bot-ui", description: "为 Bot 制作交互页面，验证事件入口与密钥边界。", text: ui },
  { name: "routine-healthcheck", description: "按用户要求手动检查可见任务的重复与 Token 浪费。", text: routines },
  { name: "transcript-healthcheck", description: "按用户要求手动分析对话摩擦并提出有证据的建议。", text: transcripts },
].map(skill => ({ ...skill, source: "builtin:dr-eggbot", enabled: true, warnings: [] }));

export function drEggbotTemplate(defaults: NewBotDefaults): NewBotDefaults {
  return {
    profile: {
      ...structuredClone(defaults.profile),
      ...DR_EGGBOT,
      title: t("templates.drEggbot.title"),
      description: t("templates.drEggbot.description"),
      soul,
      chiefOfStaff: false,
      managedSections: [],
      avatarUrl: "",
      avatarCrop: undefined,
      mascotExpression: undefined,
      mascotBodyColor: undefined,
      mascotFaceColor: undefined,
      mascotMaterial: undefined,
    },
    memory: { "MEMORY.md": memory },
    skills: structuredClone([...DR_EGGBOT_SKILLS]),
    routines: [],
  };
}
