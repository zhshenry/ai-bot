import { FolderOpen } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { isOwnThreadFolder } from "../../shared/thread-folder";
import { shortPath } from "@/lib/short-path";
import { t } from "@/lib/i18n";
import { useOwnerOrAdmin } from "@/lib/use-owner-or-admin";
import type { Bot } from "@/state/store";
import { useWorkingFolder } from "./bot-settings/AccessSection";
import { HelpTip } from "./bot-settings/HelpTip";

export function WorkingFolderSettings({ bot, home }: { bot: Bot; home?: string }) {
  const owner = useOwnerOrAdmin();
  const task = bot.tasks?.find((candidate) => candidate.threadId === bot.threadId);
  const cwd = task?.cwd === undefined ? bot.cwd : task.cwd;
  const { draft, setDraft, error, saving, canPick, save, pick } = useWorkingFolder({ id: bot.id, cwd: cwd ?? bot.cwd }, true);
  const [editing, setEditing] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(false);
  const disabled = saving || bot.busy;
  const custom = Boolean(bot.cwd) || (cwd !== undefined && !isOwnThreadFolder(cwd, bot.id, bot.threadId));
  const close = () => { returnFocus.current = true; setEditing(false); setDraft(null); };
  useEffect(() => {
    if (returnFocus.current && !editing && !saving) {
      returnFocus.current = false;
      trigger.current?.focus();
    }
  });

  return <div className="mt-4 rounded-xl border border-hairline/50 p-4" data-testid="working-folder">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex items-center gap-1.5">
        <h3 className="text-[15px] font-semibold text-ink">{t("computer.files.currentFolder")}</h3>
        <HelpTip text={t("computer.files.folderHint")} />
      </div>
      {owner === true && <button ref={trigger} type="button" disabled={disabled} onClick={() => {
        if (canPick) void pick();
        else { setDraft(cwd ?? ""); setEditing(true); }
      }} className="ui-button shrink-0">{t("computer.files.changeFolder")}</button>}
    </div>
    <div className="mt-2 flex items-start gap-2">
      <FolderOpen size={15} className="mt-0.5 shrink-0 text-ink-secondary" aria-hidden="true" />
      <span className="min-w-0 break-all font-mono text-[12px] text-ink" title={cwd ?? undefined}>
        {cwd ? shortPath(cwd, home) : cwd === null ? t("computer.files.homeFolder") : t("computer.files.privateFolder", { name: bot.name })}
      </span>
    </div>
    {editing && <form noValidate className="mt-3 flex flex-col gap-2" onSubmit={async (event) => {
      event.preventDefault();
      const path = draft?.trim();
      if (path && await save(path)) close();
    }} onKeyDown={(event) => {
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); if (!saving) close(); }
    }}>
      <input autoFocus className="h-9 min-w-0 rounded-lg border border-hairline bg-inset px-2.5 font-mono text-[13px] text-ink outline-none placeholder:text-ink-tertiary focus:border-accent-border" aria-label={t("computer.files.folder")} placeholder={t("botAccess.folder.placeholder")} value={draft ?? ""} disabled={disabled} onChange={(event) => setDraft(event.target.value)} />
      <div className="flex justify-end gap-2">
        <button type="button" className="ui-button" disabled={saving} onClick={close}>{t("common.cancel")}</button>
        <button type="submit" className="ui-button" disabled={disabled || !draft?.trim()}>{t("common.save")}</button>
      </div>
    </form>}
    {owner === true && custom && <button type="button" className="mt-2 cursor-pointer text-[12px] text-accent-text hover:underline disabled:opacity-50" disabled={disabled} onClick={async () => { if (await save(null)) close(); }}>{t("computer.files.usePrivateFolder")}</button>}
    {bot.busy && <p className="mt-2 text-[12px] text-ink-secondary">{t("computer.files.stopBeforeChange")}</p>}
    {error && <p role="alert" className="mt-2 break-words text-[12px] text-danger">{error}</p>}
  </div>;
}
