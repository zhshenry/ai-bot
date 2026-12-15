import { useId, useRef, useState, type ReactNode } from "react";
import { Check, ChevronRight, Copy, Download, FileText, Mail, MessageCircle } from "lucide-react";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/cn";
import { useCopyFeedback } from "@/lib/copy-text";
import type { CommunicationContent } from "@/lib/communication-card-data";
import { formatBytes } from "@/lib/memory";
import { formatProgressSize } from "@/lib/live-activity";
import { ELEVATED_CARD } from "./elevated";

const CONTROL = "rounded-lg text-ink-secondary hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus";

export function CommunicationCard({ data, account, actions, note, details }: {
  data: CommunicationContent;
  account?: string;
  actions?: ReactNode;
  note?: ReactNode;
  details?: ReactNode;
}) {
  const [expanded, setExpanded] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const bodyId = useId();
  const mail = data.kind === "mail", draft = data.direction === "draft";
  const title = draft ? t(mail ? "communication.mailDraft" : "communication.messageDraft") : data.senderName || data.from || t(mail ? "communication.receivedMail" : "communication.receivedMessage");
  const source = mail ? t("communication.mailSource") : "WeLink";
  const subtitle = [source, !mail && draft && data.to?.length ? t("communication.toLine", { to: data.to.join(", ") }) : data.conversation, data.time ? new Date(data.time).toLocaleString() : undefined].filter(Boolean).join(" · ");
  const fields = [
    { label: t("communication.from"), value: draft ? account : data.from },
    { label: t("communication.to"), value: data.to?.join(", ") },
    { label: t("communication.cc"), value: data.cc?.join(", ") },
    { label: t("communication.bcc"), value: data.bcc?.join(", ") },
    { label: t("communication.subject"), value: draft ? data.subject : undefined },
  ];
  const copied = useCopyFeedback([source, ...fields.filter(field => field.value).map(field => `${field.label}: ${field.value}`), ...(!draft && data.subject ? [`${t("communication.subject")}: ${data.subject}`] : []), data.text].join("\n"));
  const Icon = mail ? Mail : MessageCircle;
  return <section aria-label={title} data-communication-card={`${data.kind}-${data.direction}`}
    className={cn("w-full max-w-[560px] rounded-[26px] p-5 text-start text-[14px] leading-5 text-ink", ELEVATED_CARD)}
    onKeyDown={event => { if (event.key === "Escape" && expanded) { event.stopPropagation(); setExpanded(false); trigger.current?.focus(); } }}>
    <header className="flex min-w-0 items-start gap-3">
      <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-ink/[0.05] text-ink-secondary"><Icon size={23} strokeWidth={1.7} aria-hidden="true" /></span>
      <div className="min-w-0 flex-1">
        <p className="break-words text-[16px] font-semibold leading-6 [overflow-wrap:anywhere]">{title}</p>
        <p className="mt-0.5 break-words text-[13px] leading-5 text-ink-secondary [overflow-wrap:anywhere]">{subtitle}</p>
      </div>
      <button type="button" aria-label={t("common.copy")} title={t("common.copy")} onClick={copied.copy} className={cn(CONTROL, "flex size-8 shrink-0 items-center justify-center")}>
        {copied.state === "copied" ? <Check size={17} aria-hidden="true" /> : <Copy size={17} aria-hidden="true" />}
      </button>
    </header>
    <span role="status" className={copied.state === "failed" ? "mt-2 block text-[12px] text-danger" : "sr-only"}>{copied.state === "failed" ? t("common.copyFailed") : copied.state === "copied" ? t("communication.copied") : ""}</span>
    {mail && <dl className="mt-4 space-y-1.5 border-b border-ink/10 pb-4">{fields.filter(field => field.value).map(field => <div key={field.label} className="flex min-w-0 gap-3">
      <dt className="w-12 shrink-0 text-ink-secondary">{field.label}</dt><dd className="min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]">{field.value}</dd>
    </div>)}</dl>}
    {!mail && draft && account && <p className="mt-4 text-[13px] text-ink-secondary">{t("communication.senderAccount", { account })}</p>}
    {mail && !draft && data.subject && <h3 className="mt-4 break-words text-[16px] font-semibold leading-6 [overflow-wrap:anywhere]">{data.subject}</h3>}
    <div id={bodyId} tabIndex={draft || expanded ? 0 : undefined} className={cn("mt-4 whitespace-pre-wrap text-[16px] leading-6 [overflow-wrap:anywhere]", draft || expanded ? "max-h-72 overflow-y-auto overscroll-contain" : "line-clamp-3")}>{data.text}</div>
    {data.attachments && data.attachments.length > 0 && <div className="mt-4 space-y-3">{data.attachments.map((file, index) => <div key={index} className="flex min-w-0 items-center gap-3">
      <FileText size={24} className="shrink-0 text-ink-secondary" aria-hidden="true" />
      <div className="min-w-0 flex-1"><p className="break-words [overflow-wrap:anywhere]">{file.name}</p>{file.size !== undefined && <p className="text-[12px] text-ink-secondary">{formatProgressSize(file.size) ?? formatBytes(file.size)}</p>}</div>
      <button type="button" disabled aria-label={t("communication.downloadUnavailable")} title={t("communication.downloadUnavailable")} className="flex size-8 shrink-0 items-center justify-center rounded-lg text-ink-tertiary disabled:cursor-not-allowed"><Download size={20} aria-hidden="true" /></button>
    </div>)}<p className="text-[12px] leading-5 text-ink-secondary">{t("communication.downloadUnavailable")}</p></div>}
    {!draft && <button ref={trigger} type="button" aria-expanded={expanded} aria-controls={bodyId} onClick={() => setExpanded(!expanded)} className={cn(CONTROL, "mt-4 inline-flex min-h-8 items-center gap-1 text-[13px]")}>
      {t(expanded ? "communication.collapse" : data.partial ? "communication.viewReadText" : "communication.viewFull")}<ChevronRight size={15} aria-hidden="true" className={expanded ? "rotate-90" : undefined} />
    </button>}
    {data.partial && <p className="mt-2 text-[12px] leading-5 text-ink-secondary">{t("communication.partial")}</p>}
    {note && <div className="mt-4 text-[13px] leading-5 text-ink-secondary">{note}</div>}
    {actions && <div data-communication-actions className="mt-5 flex flex-wrap items-center gap-2.5">{actions}</div>}
    {details}
  </section>;
}
