import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Check, ChevronDown, Copy, FileText, Mail, MessageCircle } from "lucide-react";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/cn";
import { useCopyFeedback } from "@/lib/copy-text";
import type { CommunicationContent } from "@/lib/communication-card-data";
import { formatBytes } from "@/lib/memory";
import { formatProgressSize } from "@/lib/live-activity";
import { WeLinkBody } from "./WeLinkBody";
import { ELEVATED_CARD } from "./elevated";

const CONTROL = "rounded-lg text-ink-secondary hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus";

export function CommunicationCopy({ text }: { text: string }) {
  const copied = useCopyFeedback(text);
  return <>
    <button type="button" aria-label={t("common.copy")} title={t("common.copy")} onClick={copied.copy}
      className={cn(CONTROL, "relative z-10 flex size-8 shrink-0 items-center justify-center")}>
      {copied.state === "copied" ? <Check size={17} aria-hidden="true" /> : <Copy size={17} aria-hidden="true" />}
    </button>
    <span role="status" className={copied.state === "failed" ? "text-[12px] text-ink-secondary" : "sr-only"}>{copied.state === "failed" ? t("common.copyFailed") : copied.state === "copied" ? t("communication.copied") : ""}</span>
  </>;
}

export function CommunicationCard({ data, account, actions, note, details, threadId, submitted }: {
  data: CommunicationContent;
  account?: string;
  submitted?: boolean;
  threadId?: string;
  actions?: ReactNode;
  note?: ReactNode;
  details?: ReactNode;
}) {
  const [expanded, setExpanded] = useState(false);
  const [showDetails, setShowDetails] = useState(false);
  const detailsId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const bodyId = useId();
  const mail = data.kind === "mail", draft = data.direction === "draft";
  const body = useRef<HTMLDivElement>(null);
  const [clipped, setClipped] = useState(false);
  useLayoutEffect(() => {
    const el = body.current;
    if (!el || draft || expanded) return;
    const measure = () => setClipped(el.scrollHeight > el.clientHeight + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [draft, expanded, data.text]);

  const source = mail ? t("communication.mailSource") : "WeLink";
  const heading = draft ? t(mail ? "communication.mailDraft" : submitted ? "communication.messageLabel" : "communication.messageDraft") : t(mail ? "communication.receivedMail" : "communication.receivedMessage");
  const title = mail ? data.subject || heading : draft && data.to?.length ? t("communication.toLine", { to: data.to.join(", ") }) : data.isSelf ? t("communication.me") : data.senderName || data.from || heading;
  const subtitle = [draft ? "WeLink · " + heading : source, !draft && (mail ? data.senderName : data.conversationName || data.conversation),
    !mail && draft && account && t("communication.senderAccount", { account }), data.time && new Date(data.time).toLocaleString()].filter(Boolean).join(" · ");
  const fields = [
    { label: t("communication.from"), value: draft ? account : data.from },
    { label: t("communication.to"), value: data.to?.join(", ") },
    { label: t("communication.cc"), value: data.cc?.join(", ") },
    { label: t("communication.bcc"), value: data.bcc?.join(", ") },
    { label: t("communication.subject"), value: data.subject },
  ];

  const copy = [source, ...fields.filter(field => field.value).map(field => field.label + ": " + field.value), data.text].join("\n");
  const Icon = mail ? Mail : MessageCircle;
  return <section aria-label={heading} data-communication-card={data.kind + "-" + data.direction}
    className={cn("w-full min-w-0 max-w-[560px] rounded-[23px] p-4 text-start text-[14px] leading-5 text-ink sm:p-5", ELEVATED_CARD)}
    onKeyDown={event => { if (event.key === "Escape" && expanded) { event.stopPropagation(); setExpanded(false); trigger.current?.focus(); } }}>
    <header className="flex min-w-0 flex-wrap items-center gap-2">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-ink/5 text-ink-secondary sm:size-10"><Icon size={21} strokeWidth={1.7} aria-hidden="true" /></span>
      <div className="min-w-0 flex-1">
        <p className="text-[16px] font-semibold leading-6 [overflow-wrap:anywhere]">{title}</p>
        <p className="mt-0.5 text-[13px] leading-5 text-ink-secondary [overflow-wrap:anywhere]">{subtitle}</p>
      </div>
      <CommunicationCopy text={copy} />
      {details && <button type="button" className={cn(CONTROL, "flex min-h-8 items-center gap-1 text-[13px]")}
        aria-expanded={showDetails} aria-controls={detailsId} onClick={() => setShowDetails(!showDetails)}>
        {t("communication.details")}<ChevronDown size={14} className={showDetails ? "rotate-180" : undefined} />
      </button>}
    </header>
    {mail && <dl className="mt-3 space-y-1 text-[13px]">{fields.slice(0, 4).filter(field => field.value).map(field => <div key={field.label} className="flex min-w-0 gap-2">
      <dt className="w-12 shrink-0 text-ink-secondary">{field.label}</dt><dd className="min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]">{field.value}</dd>
    </div>)}</dl>}
    {data.quotedText && <blockquote className="mt-3 border-s-2 border-ink/20 ps-3 text-[13px] text-ink-secondary [overflow-wrap:anywhere]">{data.quotedText}</blockquote>}
    <WeLinkBody key={JSON.stringify([threadId, data.sourceId, data.bodyKey])} data={data} threadId={threadId}>
      <div className="mt-4 rounded-[14px] bg-ink/[0.045] px-4 py-3.5">
        <div ref={body} id={bodyId} tabIndex={draft || expanded ? 0 : undefined} dir="auto"
          className={cn("whitespace-pre-wrap text-[17px] leading-[26px] [overflow-wrap:anywhere]", draft || expanded ? "max-h-72 overflow-y-auto overscroll-contain" : "line-clamp-3")}>{data.text}</div>
      </div>
      {!draft && (clipped || expanded) && <button ref={trigger} type="button" aria-expanded={expanded} aria-controls={bodyId} onClick={() => setExpanded(!expanded)} className={cn(CONTROL, "mt-2 inline-flex min-h-8 items-center gap-1 text-[13px]")}>
        {t(expanded ? "communication.collapse" : data.partial ? "communication.viewReadText" : "communication.viewFull")}<ChevronDown size={15} aria-hidden="true" className={expanded ? "rotate-180" : undefined} />
      </button>}
    </WeLinkBody>
    {data.incompleteFields && <p className="mt-1 text-[12px] text-ink-secondary">{t("communication.incompleteFields")}</p>}
    {data.attachments?.map((file, index) => <div key={index} className="mt-3 flex min-w-0 items-center gap-2 text-[13px]">
      <FileText size={20} className="shrink-0 text-ink-secondary" aria-hidden="true" />
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{file.name}</span>
      <span className="text-[12px] text-ink-secondary">{formatProgressSize(file.size) ?? formatBytes(file.size)}</span>
    </div>)}
    {Boolean(data.attachments?.length) && <p className="mt-2 text-[12px] text-ink-secondary">{t("communication.downloadUnavailable")}</p>}
    {details && <div id={detailsId} hidden={!showDetails} className="mt-3 text-[13px] text-ink-secondary">{showDetails && details}</div>}
    {note && <div className="mt-3 text-[13px] leading-5 text-ink-secondary">{note}</div>}
    {actions && <div data-communication-actions className="mt-4 flex flex-wrap items-center justify-end gap-2">{actions}</div>}
  </section>;
}
