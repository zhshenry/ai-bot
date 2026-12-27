import { memo, useCallback, useEffect, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
import type { InlineProps } from "../components/interactive-reply";
import { t } from "../lib/i18n";
import { useActiveLocale } from "../lib/use-active-locale";
import { api, ApiError } from "../state/api";
import type { Grant } from "./data";
import { Card, Placeholder } from "./card";
import type { Frame, Value } from "./validate";
import "./card.css";

function FailedCard({threadId, messageId, canContinue, block}: InlineProps) {
  const [state, setState] = useState<"ready" | "busy" | "failed" | "stale">("ready");
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  if (!canContinue || !block.retry || !threadId || !messageId) return <small role="status">{block.issue ?? t("intelligentUi.unavailable")}</small>;
  async function retry() {
    if (request.current || !threadId || !messageId) return;
    const controller = request.current = new AbortController();
    setState("busy");
    try {
      const path = [threadId, "intelligent-ui", messageId, "retry", block.blockId].map(encodeURIComponent).join("/");
      await api("/api/threads/" + path, {method: "POST", signal: controller.signal, timeoutMs: 65000});
    } catch (error) {
      if (!controller.signal.aborted) setState(error instanceof ApiError && error.status === 409 ? "stale" : "failed");
    } finally { request.current = null; }
  }
  return <div className="notice retry-card" aria-busy={state === "busy"}>
    <div role="status">
      <strong>{t(state === "stale" ? "intelligentUi.retryStale" : state === "failed" ? "intelligentUi.retryFailed" : "intelligentUi.cardFailed")}</strong>
      {state !== "stale" && <small>{t("intelligentUi.retryHint")}</small>}
    </div>
    {state !== "stale" && <button type="button" disabled={state === "busy"} onClick={retry}>
      <RefreshCw aria-hidden="true"/>{t(state === "busy" ? "intelligentUi.retrying" : "intelligentUi.regenerate")}
    </button>}
  </div>;
}

const snapshots = new Map<string, Value[]>();
const storage = "ai-bot.ui.sliders.v1";
type Saved = Record<string, number[]>;

function read(): Saved {
  const saved = JSON.parse(localStorage.getItem(storage) ?? "{}");
  return saved && typeof saved === "object" ? saved : {};
}

async function fingerprint(key: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));
  return Array.from(new Uint8Array(bytes), v => v.toString(16).padStart(2,"0")).join("");
}

function Content({identity, threadId, block, canContinue}: InlineProps) {
  const program = block.program!;
  const binding = program.binding;
  const [saved, setSaved] = useState<{id?: string; initial?: Value[]}>();
  const [access, setAccess] = useState<Grant | null>();
  const remember = useCallback((view?: Frame) => {
    if (!view || binding) return;
    snapshots.delete(identity);
    snapshots.set(identity, view.state);
    if (snapshots.size > 64) snapshots.delete(snapshots.keys().next().value!);
    if (!saved?.id || !view.state.length || !view.state.every(v => typeof v === "number") ||
      !view.state.every((_, i) => [...view.controls.values()].some(c => c.type === "Slider" && c.slot === i))) return;
    try {
      const records = read();
      delete records[saved.id];
      records[saved.id] = view.state;
      localStorage.setItem(storage, JSON.stringify(Object.fromEntries(Object.entries(records).slice(-64))));
    } catch { /* Storage may be disabled by the browser. */ }
  }, [identity, saved, binding]);

  useEffect(() => {
    let alive = true;
    const initial = snapshots.get(identity);
    if (binding) setSaved({});
    else void fingerprint(identity).then(id => {
      if (!alive) return;
      const values = initial ?? read()[id];
      const valid = Array.isArray(values) && values.length === program.slots && values.every(Number.isFinite);
      setSaved({id, initial: initial ?? (valid ? values : undefined)});
    }).catch(() => { if (alive) setSaved({initial}); });
    return () => { alive = false; };
  }, [identity, program, binding]);

  useEffect(() => {
    if (!binding) return;
    if (!binding.sourceMessageId || !threadId || !["result", "document"].includes(binding.ref)) {
      setAccess(null);
      return;
    }
    const url = "/api/threads/" + encodeURIComponent(threadId) + "/intelligent-ui/" +
      encodeURIComponent(binding.sourceMessageId) + "?revision=" + encodeURIComponent(binding.revision);
    let pending: AbortController | undefined;
    function refresh() {
      pending?.abort();
      pending = new AbortController();
      const {signal} = pending;
      api(url, {signal, timeoutMs: 8000}).then(data => {
        if (signal.aborted) return;
        const json = JSON.stringify(data);
        setAccess(old => old?.json === json ? old : {...binding!, json, url});
      }).catch(() => { if (!signal.aborted) setAccess(null); });
    }
    refresh();
    window.addEventListener("focus", refresh);
    const timer = window.setInterval(refresh, 30000);
    return () => {
      pending?.abort();
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [threadId, binding]);

  if (access === null) return <small role="status">{t("intelligentUi.noSource")}</small>;
  if (!saved || (binding && !access)) return <Placeholder title={block.title}/>;
  return <Card title={block.title} threadId={canContinue ? threadId : undefined} program={program}
    grant={access} initial={saved.initial} onFrame={remember}/>;
}

export default memo(function Inline(props: InlineProps) {
  useActiveLocale();
  const {identity, block} = props;
  const node = useRef<HTMLDivElement>(null);
  const [height, suspend] = useState(0);
  useEffect(() => {
    const target = node.current!;
    function update(visible: boolean) {
      suspend(visible && !document.hidden ? 0 : target.offsetHeight || 96);
    }
    let visible = true;
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      update(visible);
    }, {rootMargin:"240px"});
    const changed = () => update(visible);
    observer.observe(target);
    document.addEventListener("visibilitychange", changed);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", changed);
    };
  }, []);
  const key = JSON.stringify([identity, block.program]);
  return <div className="intelligent-reply" ref={node} style={{minHeight: height}}>
    {block.pending ? <Placeholder title={block.title}/> : block.program?.version !== 1 ?
      <FailedCard {...props} key={identity}/> :
      !height && <Content {...props} key={key} identity={key}/>}
  </div>;
}, (a,b) => a.identity === b.identity && a.canContinue === b.canContinue && JSON.stringify(a.block) === JSON.stringify(b.block));
