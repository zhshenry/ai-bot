import { AppWindow, PinOff, RotateCw } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { t } from "@/lib/i18n";
import { setWebPanels, useWebPanels } from "@/lib/web-panel-preferences";
import type { PinnedChatPage, WebPanel } from "@/lib/web-panels";
import { useStore, type Bot } from "@/state/store";
import { useAppPagePatch } from "@/state/held-tails";
import type { AppDocument } from "../../shared/app";
import { AppDocumentError, fetchAppDocument } from "./app/app-api";
import { AppFrame, type AppFrameHandle } from "./app/AppFrame";
import { AppPlaceholder } from "./app/AppChrome";

export function WebPanelPage() {
  const { state, dispatch } = useStore();
  const panels = useWebPanels();
  const panel = panels.find((entry) => entry.id === state.webPanelId && entry.page !== undefined);

  // A removed panel leaves nothing to show: go back to the conversation.
  useEffect(() => {
    if (!panel) dispatch({ type: "showChat" });
  }, [panel, dispatch]);

  if (!panel?.page) return null;
  return <PinnedChatPageView key={panel.id} panel={panel} page={panel.page} panels={panels} />;
}

type PageLoad = { doc: AppDocument } | { failure: string };

/** The page's current version when its chat is loaded in the app ("" when it isn't): a bot replacing the page, or a
 * live folder it watches changing, updates this, and the pinned view fetches the new page, as the chat does. */
function storedPageVersion(bots: readonly Bot[] | undefined, page: PinnedChatPage): string {
  const bot = bots?.find((candidate) => candidate.id === page.botId);
  if (!bot || bot.threadId !== page.threadId) return "";
  const app = bot.messages.find((message) => message.id === page.messageId)?.app;
  return app ? `${app.doc}:${app.rev ?? 0}` : "";
}

function PinnedChatPageView({ panel, page, panels }: { panel: WebPanel; page: PinnedChatPage; panels: readonly WebPanel[] }) {
  const { state, dispatch } = useStore();
  // Only a new stored version means the page changed: while its chat is not loaded (switching threads) it stays put.
  const patched = useAppPagePatch(page.threadId, page.messageId);
  const stored = storedPageVersion(state.bots, page) || patched;
  const [version, setVersion] = useState(stored);
  if (stored && stored !== version) setVersion(stored);
  const [reloads, setReloads] = useState(0);
  const [load, setLoad] = useState<PageLoad | null>(null);
  const handle = useRef<AppFrameHandle | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoad(null);
    fetchAppDocument(page.threadId, page.messageId, controller.signal).then(
      (doc) => { if (!controller.signal.aborted) setLoad({ doc }); },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        setLoad({ failure: error instanceof AppDocumentError && !error.failure.offline ? error.failure.error : t("app.strip.offline") });
      },
    );
    return () => controller.abort();
  }, [page.threadId, page.messageId, reloads, version]);

  const unpin = () => setWebPanels(panels.filter((entry) => entry.id !== panel.id));

  return (
    <main className="flex min-w-0 flex-1 flex-col bg-app" aria-label={panel.name} data-pinned-page={page.messageId}>
      <header className="flex items-center gap-2 border-b border-hairline/40 px-4 py-2.5">
        <AppWindow size={16} className="shrink-0 text-ink-secondary" />
        <h1 className="min-w-0 flex-1 truncate text-[14px] font-semibold text-ink">{panel.name}</h1>
        <button
          type="button"
          className="ui-icon-button shrink-0"
          aria-label={t("webPanels.page.reload")}
          title={t("webPanels.page.reload")}
          onClick={() => setReloads((n) => n + 1)}
        >
          <RotateCw size={16} />
        </button>
        <button type="button" className="ui-button" onClick={unpin}>
          <PinOff size={14} />
          {t("chat.preview.unpin")}
        </button>
      </header>
      {load && "doc" in load ? (
        <div className="relative min-h-0 flex-1">
          <AppFrame
            doc={load.doc}
            botId={page.botId}
            threadId={page.threadId}
            title={panel.name}
            height={600}
            handle={handle}
            onHeight={() => {}}
            onProblem={() => {}}
            onTeardownRequested={() => dispatch({ type: "showChat" })}
            fill
          />
        </div>
      ) : load ? (
        <div role="alert" className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
          <p className="text-[14px] font-medium text-ink">{t("webPanels.page.pageGone")}</p>
          <p className="max-w-sm text-[13px] text-ink-secondary">{load.failure}</p>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 items-center justify-center">
          <AppPlaceholder height={120} loading />
        </div>
      )}
    </main>
  );
}
