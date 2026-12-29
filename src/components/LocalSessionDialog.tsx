import { useId, useRef } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { useModalDialog } from "@/hooks/use-modal-dialog";
import { t } from "@/lib/i18n";
import { LocalAiConnectedSessions } from "./LocalAiConnectedSessions";

export function LocalSessionDialog({ application, appName, onClose, onContinue }: {
  application: string; appName: string; onClose(): void; onContinue(id: string): void;
}) {
  const dialog = useRef<HTMLDivElement>(null);
  const title = useId();
  useModalDialog(dialog, onClose);
  return createPortal(
    <div data-native-view-overlay="" className="fixed inset-0 z-[65] grid place-items-center bg-black/40 p-3"
      onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}
      onKeyDown={event => { if (event.key === "Tab") event.stopPropagation(); }}>
      <div ref={dialog} role="dialog" aria-modal="true" aria-labelledby={title} tabIndex={-1} data-local-session-dialog={application}
        className="ui-modal apps-surface flex h-[650px] max-h-[calc(100dvh-24px)] w-full min-w-0 max-w-[620px] flex-col overflow-hidden rounded-2xl border border-hairline bg-panel text-ink shadow-2xl">
        <header className="flex shrink-0 items-center gap-3 px-4 pt-4 pb-3 sm:px-6 sm:pt-5">
          <div id={title} className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3">
            <h3 className="text-lg font-semibold">{t("connectionDetail.manageSessions")}</h3>
            <span className="truncate text-[13px] text-ink-secondary" title={appName}>{appName}</span>
          </div>
          <button type="button" className="grid size-8 shrink-0 place-items-center rounded-full text-ink-secondary hover:bg-control"
            aria-label={t("common.close")} onClick={onClose}><X size={18} /></button>
        </header>
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain px-4 pb-4 text-[13px] sm:px-6 [&_[data-connection-card]]:overflow-visible!">
          <LocalAiConnectedSessions appName={appName} sources={[{ id: application, name: appName }]} onContinue={onContinue} />
        </div>
      </div>
    </div>, document.body,
  );
}
