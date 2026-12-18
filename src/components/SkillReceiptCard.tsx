import { useContext, useId, useRef, useState } from "react";
import { Check, ChevronDown, LoaderCircle, Undo2, Users } from "lucide-react";
import { StoreContext } from "@/state/store";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { changedText } from "@/lib/operation-receipts";
import type { LocaleKey } from "@/locales";
import { redactSecretsInText } from "../../shared/redact";
import type { SkillRequestAction, SkillRequestCardData, SkillShareRecord } from "../../shared/skill-request";
import { BotAvatar } from "./Avatar";
import { ELEVATED_CARD } from "./elevated";

const TITLES: Record<SkillRequestAction, [LocaleKey, LocaleKey]> = {
  create: ["receipt.skill.create", "receipt.skill.undoCreate"],
  update: ["receipt.skill.update", "receipt.skill.undoUpdate"],
  enable: ["receipt.skill.enable", "receipt.skill.undoEnable"],
  disable: ["receipt.skill.disable", "receipt.skill.undoDisable"],
  delete: ["receipt.skill.delete", "receipt.skill.undoDelete"],
};
const ACTION = "inline-flex min-h-8 items-center justify-center gap-1 rounded-full px-2 text-[13px] text-ink-secondary hover:bg-inset hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:opacity-60 pointer-coarse:min-h-10";

function SkillField({ label, action, before, after }: { label: string; action: SkillRequestAction; before?: string; after?: string }) {
  // Undo snapshots can hold the unredacted original. Mask both sides before comparing them.
  const old = before === undefined ? undefined : redactSecretsInText(before);
  const next = after === undefined ? undefined : redactSecretsInText(after);
  const diff = action === "update" && old !== undefined && next !== undefined ? changedText(old, next) : undefined;
  function side(title: LocaleKey, value: string | undefined, key: "before" | "after") {
    const parts = diff?.[key];
    return <div>
      <dt className="mb-1 text-[12px] text-ink-tertiary">{t(title)}</dt>
      <dd className="whitespace-pre-wrap text-[14px] leading-6 [overflow-wrap:anywhere]">
        {parts?.[1] ? <>{parts[0]}<mark className={cn("rounded-sm text-ink", key === "before" ? "bg-danger/10" : "bg-success/15")}>{parts[1]}</mark>{parts[2]}</>
          : value ?? t(key === "before" && action === "update" ? "receipt.beforeMissing" : "receipt.skill.missing")}
      </dd>
    </div>;
  }
  return <div className="space-y-2">
    <p className="text-[13px] font-medium text-ink-secondary [overflow-wrap:anywhere]">{label}</p>
    <dl className="space-y-2">
      {action !== "create" && side(action === "delete" ? "receipt.skill.deleted" : "receipt.before", old, "before")}
      {action !== "delete" && side(action === "create" ? "receipt.skill.created" : "receipt.after", next, "after")}
    </dl>
  </div>;
}

function SkillDetails({ skill }: { skill: SkillRequestCardData }) {
  const { action, previous, preview } = skill;
  if (action === "enable" || action === "disable") {
    return <SkillField label={t("receipt.skill.state")} action={action}
      before={t(action === "enable" ? "receipt.skill.disabled" : "receipt.skill.enabled")}
      after={t(action === "enable" ? "receipt.skill.enabled" : "receipt.skill.disabled")} />;
  }
  const before = new Map(previous?.references?.map(file => [file.path, file.content]));
  const after = new Map(skill.references?.map(file => [file.path, file.content]));
  return <>
    <SkillField label={t("receipt.skill.content")} action={action}
      before={action === "delete" ? preview ?? previous?.preview : previous?.preview} after={preview} />
    {[...new Set([...before.keys(), ...after.keys()])].map(path =>
      <SkillField key={path} label={path} action={action}
        before={before.get(path) ?? (previous ? t("receipt.skill.absent") : undefined)}
        after={after.get(path) ?? t("receipt.skill.absent")} />)}
  </>;
}

export function SkillReceiptCard({ skill, name, summary, subtitle, undone, undoing, error, shared, sharing, onUndo, onShare }: {
  skill: SkillRequestCardData; name: string; summary: string; subtitle: string; undone: boolean; undoing: boolean;
  error?: string; shared?: SkillShareRecord; sharing: boolean; onUndo?: () => void; onShare?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null), id = useId();
  const actor = useContext(StoreContext)?.state.bots?.find(bot => bot.id === skill.botId) ?? { name, color: "blue" as const };
  const title = t(TITLES[skill.action][undone ? 1 : 0]);
  const assigned = shared?.assigned.filter(bot => bot.botId !== skill.botId).map(bot => bot.name) ?? [];
  const skipped = shared?.skipped.map(bot => bot.name) ?? [];
  const warning = error ?? (!shared && !undone && skill.shareError ? t("approval.applied.shareFailed", { error: skill.shareError }) : undefined);
  return <section data-applied-change={name} data-skill-receipt={skill.action} aria-label={undone ? title : summary}
    className={cn("w-full min-w-0 max-w-[560px] rounded-[26px] p-4 text-ink", ELEVATED_CARD)}
    onKeyDown={event => {
      if (open && event.key === "Escape") { event.stopPropagation(); setOpen(false); trigger.current?.focus(); }
    }}>
    <header className="mb-4 flex items-center gap-2.5">
      {undone ? <Undo2 size={18} aria-hidden="true" className="text-ink-tertiary" /> : <Check size={18} aria-hidden="true" className="text-success" />}
      <h3 className={cn("text-[16px] font-semibold leading-6", undone && "text-ink-secondary")}>{title}</h3>
    </header>
    <div className="mb-4 flex min-w-0 items-center gap-3">
      <BotAvatar bot={actor} state="happy" size={32} animated={false} motion="none" motionKey={0} label="" />
      <p className="truncate text-[15px] font-semibold leading-5" title={actor.name}>{actor.name}</p>
    </div>
    <div className="border-t border-hairline/60 py-3">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <div className="min-w-0 flex-1 basis-40 leading-5">
          <p className="text-[13px] text-ink-secondary">{t("skillBurger.editName")}</p>
          <p className="mt-1 text-[14px] [overflow-wrap:anywhere]">{skill.name}</p>
        </div>
        <div className="ms-auto flex flex-wrap items-center justify-end gap-1.5">
          <button type="button" ref={trigger} className={ACTION} aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen(!open)}>
            {t(open ? "receipt.hideDetails" : "approval.applied.details")}<ChevronDown size={13} aria-hidden="true" className={open ? "rotate-180" : undefined} />
          </button>
          {onShare && <button type="button" onClick={onShare} disabled={sharing || undoing} className={cn(ACTION, "text-accent")}>
            <Users size={14} aria-hidden="true" />{t(sharing ? "approval.applied.sharingSkill" : "approval.applied.shareSkill")}
          </button>}
          {onUndo && <button type="button" onClick={onUndo} disabled={undoing || sharing} className={cn(ACTION, "gap-1.5 border border-hairline/70 px-3 text-ink")}>
            {undoing ? <LoaderCircle size={14} aria-hidden="true" className="animate-spin motion-reduce:animate-none" /> : <Undo2 size={14} aria-hidden="true" />}
            {t(undoing ? "approval.applied.undoing" : "approval.applied.undo")}
          </button>}
        </div>
      </div>
      {shared && !undone && <div role="status" className="mt-2 text-[13px] leading-5 text-ink-secondary [overflow-wrap:anywhere]">
        <p>{assigned.length ? t("approval.applied.sharedSkill", { names: assigned.join(", ") }) : t("approval.applied.sharedSkillNobody")}</p>
        {skipped.length > 0 && <p>{t("approval.applied.shareSkipped", { names: skipped.join(", ") })}</p>}
      </div>}
      {!undone && warning && <p role="alert" className="mt-2 break-words text-[13px] leading-5 text-warning">{warning}</p>}
      {open && <div id={id} role="region" aria-label={t("approval.aria.skillDetails")} tabIndex={0}
        className="mt-3 max-h-80 space-y-4 overflow-auto border-t border-hairline/60 pt-3 outline-none focus-visible:ring-2 focus-visible:ring-focus">
        <SkillDetails skill={skill} />
        {subtitle && <details className="text-[12px] text-ink-tertiary">
          <summary className="cursor-pointer rounded py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus">{t("receipt.originalRecord")}</summary>
          <pre className="mt-2 whitespace-pre-wrap break-words rounded-lg bg-inset p-3 text-[12px] leading-5">{redactSecretsInText(subtitle)}</pre>
        </details>}
      </div>}
    </div>
  </section>;
}
