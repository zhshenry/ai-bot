import { useEffect, useRef, useState, type ReactNode } from "react";
import type { CommunicationContent } from "@/lib/communication-card-data";
import { api } from "@/state/api";
import { t } from "@/lib/i18n";

interface Segment {
  details?: { to?: string[]; cc?: string[]; attachments: { name: string; size: number }[]; incomplete: boolean };
  text: string; offset: number; nextOffset: number | null; textLength: number; capturedAt: number }

export function useWelinkBody(data: CommunicationContent, threadId?: string) {
  const [body, setBody] = useState<Segment>();
  const [state, setState] = useState<"idle" | "loading" | "failed">("idle");
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  const load = async () => {
    if (!threadId || active.current || !data.sourceId || !data.bodyKey || body?.nextOffset === null) return;
    const abort = new AbortController();
    active.current = abort;
    setState("loading");
    const offset = body?.nextOffset ?? 0;
    try {
      const result = await api<Segment>(`/api/threads/${encodeURIComponent(threadId)}/messages/${encodeURIComponent(data.sourceId)}/welink-body?key=${encodeURIComponent(data.bodyKey)}&offset=${offset}${data.pageQuery ? "&query=" + encodeURIComponent(data.pageQuery) : ""}`, { signal: abort.signal });
      if (abort.signal.aborted) return;
      if (typeof result.text !== "string" || result.offset !== offset || !Number.isSafeInteger(result.textLength) ||
        !Number.isFinite(result.capturedAt) || offset + result.text.length !== (result.nextOffset ?? result.textLength) ||
        (body && (body.capturedAt !== result.capturedAt || body.textLength !== result.textLength)) ||
        (result.nextOffset !== null && (!Number.isSafeInteger(result.nextOffset) || result.nextOffset <= offset || result.nextOffset > result.textLength))) {
        setState("failed");
        return;
      }
      setBody({ ...result, details: body?.details ?? result.details, text: (body?.text ?? "") + result.text });
      setState("idle");
    } catch {
      if (!abort.signal.aborted) setState("failed");
    } finally { active.current = null; }
  };
  return { state, body, load };
}

export function WeLinkBody({ data, threadId, children }: { data: CommunicationContent; threadId?: string; children: ReactNode }) {
  const { state, body, load } = useWelinkBody(data, threadId);
  const [collapsed, setCollapsed] = useState(false);
  if (!data.partial || !threadId) return children;
  if (!data.bodyKey || !data.sourceId) return <>{children}<p className="mt-1 text-[12px] text-ink-secondary">{t("communication.noBody")}</p></>;
  const control = "rounded-md py-1 text-[13px] font-medium text-accent-text hover:underline";
  return <>
    <div hidden={Boolean(body && !collapsed)}>{children}</div>
    {body && !collapsed && <div tabIndex={0} dir="auto" className="my-2 max-h-72 overflow-auto overscroll-contain whitespace-pre-wrap rounded-xl bg-ink/5 p-3 text-[15px] leading-6 [overflow-wrap:anywhere]">{body.text}</div>}
    {body && <button type="button" className={control} aria-expanded={!collapsed} onClick={() => setCollapsed(!collapsed)}>
      {t(collapsed ? "communication.readBody" : "communication.collapseBody")}
    </button>}
    {!collapsed && <>
      {body?.nextOffset != null && <p className="text-[12px] text-ink-secondary">{t("communication.bodyPartial")}</p>}
      {state === "failed" ? <p role="status" className="text-[13px] text-ink-secondary">{t("communication.bodyUnavailable")}</p>
        : body?.nextOffset !== null && <button type="button" className={control} disabled={state === "loading"} onClick={load}>
          {t(state === "loading" ? "communication.reading" : body ? "communication.nextBody" : "communication.readBody")}
        </button>}
    </>}
  </>;
}
