import { DR_EGGBOT, drEggbotTemplate } from "@/lib/dr-eggbot-template";
import { EMPTY_BOT_DEFAULTS } from "@/lib/bot-creation-draft";
import { t } from "@/lib/i18n";
import { MausAvatar } from "./Avatar";

export function DrEggbotTemplatePreview() {
  const template = drEggbotTemplate(EMPTY_BOT_DEFAULTS);
  return <div data-dr-eggbot-preview className="mx-auto max-w-2xl space-y-5">
    <div className="flex items-center gap-4">
      <MausAvatar color={DR_EGGBOT.color} bodyId={DR_EGGBOT.mascotBody} size={72} animated={false} label={DR_EGGBOT.name} />
      <div className="min-w-0">
        <h3 className="text-[18px] font-semibold text-ink">{DR_EGGBOT.name}</h3>
        <p className="mt-1 text-[13px] text-ink-secondary">{template.profile.title}</p>
      </div>
    </div>
    <p className="text-[14px] leading-relaxed text-ink-secondary">{template.profile.description}</p>
    <p className="rounded-xl bg-ink/[0.035] px-4 py-3 text-[13px] leading-relaxed text-ink-secondary">{t("templates.drEggbot.setup")}</p>
    <details open className="rounded-xl border border-hairline/40 p-4">
      <summary className="cursor-pointer text-[14px] font-medium text-ink">{t("botSettings.sections.soul")}</summary>
      <pre className="mt-3 whitespace-pre-wrap break-words font-sans text-[13px] leading-relaxed text-ink-secondary">{template.profile.soul}</pre>
    </details>
    <details className="rounded-xl border border-hairline/40 p-4">
      <summary className="cursor-pointer text-[14px] font-medium text-ink">{t("botSettings.sections.memory")}</summary>
      <pre className="mt-3 whitespace-pre-wrap break-words font-sans text-[13px] leading-relaxed text-ink-secondary">{template.memory["MEMORY.md"]}</pre>
    </details>
    <section aria-label={t("botSettings.sections.skills")} className="space-y-3">
      <h4 className="text-[14px] font-semibold text-ink">{t("botSettings.sections.skills")} · {template.skills.length}</h4>
      {template.skills.map(skill => <details key={skill.name} data-dr-eggbot-skill={skill.name} className="rounded-xl border border-hairline/40 p-4">
        <summary className="cursor-pointer break-words text-[13px] font-medium text-ink">{skill.name}</summary>
        <p className="mt-2 text-[13px] text-ink-secondary">{skill.description}</p>
        <pre className="mt-3 whitespace-pre-wrap break-words font-sans text-[13px] leading-relaxed text-ink-secondary">{skill.text}</pre>
      </details>)}
    </section>
  </div>;
}
