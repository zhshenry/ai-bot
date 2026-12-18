import { EyeOff, Trash2 } from "lucide-react";
import { useRef, useState } from "react";

import { t } from "@/lib/i18n";
import { useOwnerOrAdmin } from "@/lib/use-owner-or-admin";
import { api, ApiError } from "@/state/api";
import type { Bot } from "@/state/store";
import { ConfirmDialog } from "../ConfirmDialog";
import type { RowMenuItem } from "../use-row-menu";
import type { LibraryFile, LibraryItems } from "./library-items";

function readHidden(key: string): Set<string> {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? "[]");
    return new Set(Array.isArray(saved) ? saved : []);
  } catch { return new Set(); }
}

export function useLibraryFileActions(bot: Bot, items: LibraryItems) {
  const owner = useOwnerOrAdmin();
  const storageKey = "aibot.library.hidden.v1." + bot.id;
  const [hidden, setHidden] = useState(() => readHidden(storageKey));
  const [target, setTarget] = useState<LibraryFile | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const entry = useRef<HTMLElement | null>(null);
  const key = (item: LibraryFile | string) => typeof item === "string"
    ? JSON.stringify([bot.threadId, item]) : JSON.stringify([item.threadId, item.messageId, item.file.path]);
  const visible = (item: LibraryFile | string) => !hidden.has(key(item));
  const remove = (item: LibraryFile | string) => {
    const next = new Set([...hidden, ...readHidden(storageKey), key(item)]);
    setHidden(next);
    try { localStorage.setItem(storageKey, JSON.stringify([...next])); }
    catch { setError(t("botPanel.library.saveFailed")); }
  };
  const actions = (item: LibraryFile | string): RowMenuItem[] => {
    const menu: RowMenuItem[] = [
      { id: "remove", label: t("botPanel.library.remove"), icon: EyeOff, onSelect: () => remove(item) },
    ];
    if (owner && typeof item !== "string" && item.file.private) {
      menu.push({ id: "delete", label: t("botPanel.library.delete"), icon: Trash2, danger: true,
        onSelect: opener => { entry.current = opener; setError(""); setTarget(item); } });
    }
    return menu;
  };
  const confirm = async () => {
    if (!target || pending) return;
    setPending(true);
    setError("");
    try {
      await api(`/api/bots/${encodeURIComponent(bot.id)}/library/delete-attachment`, {
        method: "POST", body: JSON.stringify({ threadId: target.threadId, messageId: target.messageId, path: target.file.path }),
      });
      remove(target);
      setTarget(null);
    } catch (failure) {
      setError(t(failure instanceof ApiError && failure.status === 409 ? "botPanel.library.inUse" : "botPanel.library.deleteFailed"));
    } finally { setPending(false); }
  };
  const dialog = target && <ConfirmDialog open title={t("botPanel.library.deleteTitle")} icon={<Trash2 size={18} />}
    body={<>
      <span className="mb-2 block max-h-[25dvh] overflow-y-auto text-[14px] font-medium text-ink [overflow-wrap:anywhere]">{target.file.name}</span>
      {t("botPanel.library.deleteBody")}
      {error && <span role="alert" className="mt-2 block text-danger">{error}</span>}
    </>}
    confirmLabel={t("botPanel.library.delete")} pending={pending} returnFocusRef={entry}
    onCancel={() => { if (!pending) { setError(""); setTarget(null); } }} onConfirm={() => void confirm()} />;
  return { ...items, shared: items.shared.filter(visible), unshared: items.unshared.filter(visible), actions, dialog,
    warning: !target && error ? <p role="alert" className="px-3 text-[13px] text-warning">{error}</p> : null };
}
