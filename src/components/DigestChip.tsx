import { useDisclosureMotion } from "@/hooks/use-disclosure-motion";
import { ChevronDown, ClipboardList } from "lucide-react";

import { t } from "@/lib/i18n";
import { memoInLocale } from "@/lib/locale-memo";
import type { LocaleKey } from "@/locales";
import { formatDuration } from "@/lib/usage-trace";
import type { Message } from "@/state/store";
import { traceRootId } from "../../shared/usage-trace";
import { useStoreDispatch } from "@/state/store-select";
import { EXCERPT_SUMMARY_HEADER } from "../../shared/wire";
import { CompactionSummary } from "./CompactionSummary";

const WORK_KEY: Record<"noFiles" | "oneFile" | "files", Record<"oneTool" | "tools", LocaleKey>> = {
  noFiles: { oneTool: "chat.digestChipNoFilesOne", tools: "chat.digestChipNoFiles" },
  oneFile: { oneTool: "chat.digestChipOneEach", tools: "chat.digestChipOneFile" },
  files: { oneTool: "chat.digestChipOneTool", tools: "chat.digestChip" },
};
const one = (count: number | string) => String(count) === "1";

export const DigestChip = memoInLocale(function DigestChip({ message }: { message: Message }) {
  const dispatch = useStoreDispatch();
  const digest = message.digest;
  if (!digest) return null;
  const files = digest.files ? digest.files.changed.length + digest.files.added.length + digest.files.deleted.length + (digest.files.truncated ?? 0) : null;
  const worked = digest.tools.length || digest.toolCalls || digest.toolsDropped || files || digest.memory.length || digest.memoryDropped;
  const tools = digest.toolCalls ?? `${digest.tools.reduce((n, tool) => n + tool.count, 0)}${digest.toolsDropped ? "+" : ""}`;
  const label = [
    digest.durationMs > 0 ? t("trace.workedFor", { duration: formatDuration(digest.durationMs) }) : null,
    worked ? t(WORK_KEY[files === null ? "noFiles" : one(files) ? "oneFile" : "files"][one(tools) ? "oneTool" : "tools"], { tools, files: files ?? 0 }) : null,
  ].filter(Boolean).join(" · ");
  if (!label) return null;
  return (
    <div className="flex justify-start" data-testid="digest-chip">
      <span
        title={message.text ?? t("chat.digestTitle")}
        className="ui-chip max-w-[min(520px,100%)] border border-hairline/40 bg-panel text-ink-secondary"
      >
        <ClipboardList size={12} />
        <span className="truncate">{label}</span>
        <button type="button" onClick={() => dispatch({ type: "openExecution", target: { id: traceRootId(digest.threadId, digest.turnId), at: digest.at, botId: digest.botId } })} className="shrink-0 text-accent hover:underline" data-testid="view-trace">
          {t("execution.title")}
        </button>
      </span>
    </div>
  );
});

export function CompactionChip({ message }: { message: Message }) {
  const { open, mounted, onKeyDown, triggerProps, arrowClass, panelProps } = useDisclosureMotion();
  const triggerId = `${panelProps.id}-trigger`;
  if (message.compaction?.fresh) {
    return (
      <div role="separator" data-testid="fresh-start-divider" className="flex w-full items-center gap-3 py-1 text-[12px] text-ink-secondary">
        <span aria-hidden="true" className="h-px flex-1 bg-hairline" />
        <span className="text-center"><span className="font-medium">{t("chat.startFresh.divider")}</span> · {t("chat.startFresh.dividerHint")}</span>
        <span aria-hidden="true" className="h-px flex-1 bg-hairline" />
      </div>
    );
  }
  const excerpts = message.compaction?.summary.startsWith(EXCERPT_SUMMARY_HEADER);
  const engine = !message.compaction && message.engineCompaction;
  if (!message.compaction && !engine) return null;
  const title = t(engine ? "chat.engineCompactionTitle" : excerpts ? "chat.compactionExcerptTitle" : "chat.compactionTitle");
  return (
    <div className="w-full py-1 text-[13px] text-ink-secondary" data-testid={engine ? "engine-compaction-chip" : "compaction-chip"}
      onKeyDown={onKeyDown}>
      <div className="flex w-full items-center gap-3" data-context-divider>
        <span aria-hidden="true" className="h-px min-w-3 flex-1 bg-hairline" />
        <button {...triggerProps} id={triggerId} type="button"
          className="flex min-h-8 max-w-[80%] items-center gap-1.5 rounded-md px-1 text-center hover:bg-inset hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus pointer-coarse:min-h-10">
          <span>{title}</span><ChevronDown size={14} aria-hidden="true" className={`${arrowClass} ${open ? "rotate-180" : ""}`} />
        </button>
        <span aria-hidden="true" className="h-px min-w-3 flex-1 bg-hairline" />
      </div>
      <div {...panelProps}>
        {mounted && <div className="min-h-0 min-w-0">
          <div role="region" aria-labelledby={triggerId} tabIndex={0}
            className="mx-auto mt-3 max-h-[min(460px,60dvh)] max-w-[600px] overflow-auto rounded-[20px] border border-ink/10 bg-composer text-[14px] leading-6 text-ink outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus">
            {message.compaction ? <CompactionSummary summary={message.compaction.summary} /> :
              <p className="p-4 text-[13px] leading-5 text-ink-secondary">{t("chat.engineCompactionHint")}</p>}
          </div>
        </div>}
      </div>
    </div>
  );
}
