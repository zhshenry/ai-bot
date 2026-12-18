import { ChevronRight, Plus } from "lucide-react";
import { useState } from "react";
import { api, visibleMessages, type Bot } from "@/state/store";
import { useDesktopCapabilities } from "./DesktopCapabilities";
import { collectMessageFiles, fileIdentity, splitMessageAttachments, type GalleryFile } from "./AttachmentGallery";
import type { MessageAttachmentContext } from "./AttachmentPreview";
import { t } from "@/lib/i18n";
import { composerDraftKey } from "@/lib/composer-surface";
import { appendComposerDraft } from "@/lib/drafts";
import { useCanWriteIn } from "@/lib/cloud-guest";
import { useOwnerOrAdmin } from "@/lib/use-owner-or-admin";
import { WorkingFolderSettings } from "./WorkingFolderSettings";
import { FolderAccessSettings } from "./FolderAccessSettings";
import { HelpTip } from "./bot-settings/HelpTip";

const MAX_FILES = 20;

export function recentChangedFiles(bot: Bot, limit = MAX_FILES): string[] {
  const seen = new Set<string>();
  const files: string[] = [];
  const messages = visibleMessages(bot);
  for (let index = messages.length - 1; index >= 0 && files.length < limit; index -= 1) {
    const digestFiles = messages[index]!.digest?.files;
    if (!digestFiles) continue;
    for (const path of digestFiles.deleted) seen.add(path);
    for (const path of [...digestFiles.added, ...digestFiles.changed]) {
      if (seen.has(path)) continue;
      seen.add(path);
      files.push(path);
      if (files.length >= limit) break;
    }
  }
  return files;
}

interface SharedFile {
  file: GalleryFile;
  message: MessageAttachmentContext;
}

/**
 * Security: a digest records changes, not permission to read; reuse only a visible reply's existing file grant, with
 * its URL spelling and message id for the server to validate.
 */
export function sharedFileReferences(bot: Bot): Map<string, SharedFile> {
  const references = new Map<string, SharedFile>();
  const task = bot.tasks?.find((candidate) => candidate.threadId === bot.threadId);
  const cwd = task?.cwd === undefined ? bot.cwd : task.cwd;
  const windows = cwd && (/^[a-z]:[\\/]/i.test(cwd) || cwd.startsWith("\\\\"));
  const spelling = (path: string) => windows ? path.replace(/\\/g, "/") : path;
  const prefix = typeof cwd === "string" ? `${spelling(cwd).replace(/\/+$/, "")}/` : undefined;
  for (const message of [...visibleMessages(bot)].reverse()) {
    if (message.role !== "bot" || message.kind !== "text") continue;
    const attached = splitMessageAttachments(message.attachments);
    const files = [
      ...attached.files,
      ...collectMessageFiles(message.text ?? "", [...attached.images, ...attached.files.map((file) => file.path)]),
    ];
    for (const file of files) {
      const identity = file.private ? file.path : fileIdentity(file.path);
      const reference = {
        file,
        message: { threadId: bot.threadId, messageId: message.id },
      };
      // Security: only an absolute link beneath that exact folder matches; never guess by basename.
      const path = spelling(identity);
      // Windows drive and UNC prefixes are case-insensitive.
      const inFolder = prefix && (windows
        ? path.slice(0, prefix.length).toLowerCase() === prefix.toLowerCase()
        : path.startsWith(prefix));
      const keys = [identity, ...(inFolder ? [path.slice(prefix.length)] : [])];
      if (identity.startsWith("./")) keys.push(identity.replace(/^(\.\/)+/, ""));
      for (const key of keys) if (!references.has(key)) references.set(key, reference);
    }
  }
  return references;
}

export function ComputerFilesPane({ bot, onReturnToChat }: { bot: Bot; onReturnToChat?: () => void }) {
  const { capabilities } = useDesktopCapabilities();
  const home = capabilities.host.homeDir;
  const owner = useOwnerOrAdmin();
  const canWrite = useCanWriteIn(bot.threadId, bot.yourAccess);
  const [permissionsOpen, setPermissionsOpen] = useState(false);
  const addAccess = () => {
    const draftId = composerDraftKey(`bot:${bot.id}:${bot.threadId}`);
    const input = [...document.querySelectorAll<HTMLTextAreaElement>("textarea[data-composer-draft]")]
      .find(field => field.dataset.composerDraft === draftId);
    const placeholder = t("folderAccess.placeholder");
    const template = t("folderAccess.draft", { placeholder });
    if (!input?.value.endsWith(template)) appendComposerDraft(draftId, template);
    onReturnToChat?.();
    requestAnimationFrame(() => {
      if (!input?.isConnected || input.dataset.composerDraft !== draftId || !input.value.endsWith(template)) return;
      const start = input.value.length - template.length + template.indexOf(placeholder);
      input.focus();
      input.setSelectionRange(start, start + placeholder.length);
    });
  };
  return (
    <div className="flex-1 overflow-y-auto px-4 pb-4" data-testid="computer-files">
      <WorkingFolderSettings bot={bot} home={home} />
      {owner === true && <section className="mt-3 rounded-xl border border-hairline/50 p-4">
        <div className="relative flex flex-wrap items-center gap-2 text-ink">
          <div className="flex items-center gap-1.5">
            <h3 className="text-[15px] font-semibold">
              <button type="button" aria-expanded={permissionsOpen} className="cursor-pointer after:absolute after:inset-0" onClick={() => setPermissionsOpen(open => !open)}>
                {t("folderAccess.settingsTitle")}
              </button>
            </h3>
            <span className="relative flex"><HelpTip text={t("folderAccess.settingsHint")} /></span>
          </div>
          <div className="ms-auto flex items-center gap-2">
            {canWrite !== false && <button type="button" className="ui-button relative shrink-0" onClick={addAccess}>
              <Plus size={14} aria-hidden="true" />{t("folderAccess.add")}
            </button>}
            <ChevronRight size={16} className={`pointer-events-none shrink-0 text-ink-secondary transition-transform ${permissionsOpen ? "rotate-90" : ""}`} aria-hidden="true" />
          </div>
        </div>
        {permissionsOpen && <div className="mt-3"><FolderAccessSettings botId={bot.id} request={api} extraFoldersOnly /></div>}
      </section>}
    </div>
  );
}
