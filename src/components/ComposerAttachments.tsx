import { useEffect, useRef, useState } from "react";
import { CalendarClock, File as FileIcon, FileText, LoaderCircle, X } from "lucide-react";
import type { Routine } from "@/lib/routines";
import { scheduleLabel } from "@/lib/schedule-label";
import { cronPresetText } from "@/lib/cron-text";
import { cn } from "@/lib/cn";
import {
  attachmentImageUrl,
  intakeFiles,
  imageBytesLeft,
  imageSlotsLeft,
  type Attachment,
  type ImageAttachment,
  type PasteAttachment,
} from "@/lib/composer-attachments";
import { AttachmentPreviewDialog, previewImage, type PreviewImage } from "./AttachmentPreview";
import { CitationBadge } from "./CitationUI";
import type { CitationAttachment } from "@/lib/citations";
import { t } from "@/lib/i18n";
import { attachNoticeText, pasteSummaryText, sizeText } from "@/lib/attach-notice";

/** Electron 32 removed File.path — only the preload can name a file. */
export function pathForFile(file: File): string {
  return window.ogb?.getPathForFile?.(file) ?? "";
}

export function ComposerAttachments({
  items,
  onAdd,
  onRemove,
  onChangeCitation,
  onDisplayInChatBox,
  allowImages = true,
  notice,
  onNotice,
  onPendingChange,
  uploadImage,
}: {
  items: Attachment[];
  onAdd: (attachments: Attachment[]) => void;
  onRemove: (id: string) => void;
  onChangeCitation: (citation: CitationAttachment) => void;
  onDisplayInChatBox: (attachment: PasteAttachment) => void;
  allowImages?: boolean;
  notice: string | null;
  onNotice: (notice: string | null) => void;
  onPendingChange?: (pending: boolean) => void;
  uploadImage: (file: File) => Promise<Attachment | null>;
}) {
  const [dragging, setDragging] = useState(false);
  const chips = items.filter(item => item.kind !== "image" && item.kind !== "routine");
  // dragenter/dragleave fire once per element crossed, so the overlay tracks depth.
  const depth = useRef(0);
  // A drop past the images the message can still take is left out with a notice.
  const imageSlots = imageSlotsLeft(items);
  const imageBytes = imageBytesLeft(items);
  const callbacks = useRef({ onAdd, onNotice, onPendingChange, allowImages, imageSlots, imageBytes, uploadImage });
  callbacks.current = { onAdd, onNotice, onPendingChange, allowImages, imageSlots, imageBytes, uploadImage };
  const pendingDrops = useRef(new Set<symbol>());

  useEffect(() => {
    const carriesFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes("Files");

    const onEnter = (e: DragEvent) => {
      if (!carriesFiles(e)) return;
      depth.current += 1;
      setDragging(true);
    };
    const onLeave = (e: DragEvent) => {
      if (!carriesFiles(e)) return;
      depth.current = Math.max(0, depth.current - 1);
      if (depth.current === 0) setDragging(false);
    };
    // Without preventDefault the window navigates to the dropped file.
    const onOver = (e: DragEvent) => {
      if (carriesFiles(e)) e.preventDefault();
    };
    const onDrop = async (e: DragEvent) => {
      if (!carriesFiles(e)) return;
      e.preventDefault();
      depth.current = 0;
      setDragging(false);
      const files = Array.from(e.dataTransfer?.files ?? []);
      const operation = Symbol("attachment-drop");
      pendingDrops.current.add(operation);
      callbacks.current.onPendingChange?.(true);
      try {
        const { attachments, problems } = await intakeFiles(files, {
          allowImages: callbacks.current.allowImages,
          getPath: pathForFile,
          uploadImage: callbacks.current.uploadImage,
          imageSlots: callbacks.current.imageSlots,
          imageBytes: callbacks.current.imageBytes,
        });
        if (attachments.length) callbacks.current.onAdd(attachments);
        const message = attachNoticeText(problems);
        if (message) callbacks.current.onNotice(message);
      } finally {
        if (pendingDrops.current.delete(operation)) callbacks.current.onPendingChange?.(false);
      }
    };

    window.addEventListener("dragenter", onEnter);
    window.addEventListener("dragleave", onLeave);
    window.addEventListener("dragover", onOver);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragenter", onEnter);
      window.removeEventListener("dragleave", onLeave);
      window.removeEventListener("dragover", onOver);
      window.removeEventListener("drop", onDrop);
    };
  }, []);

  return (
    <>
      {dragging && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-10">
          <div className="rounded-2xl border-2 border-dashed border-accent/70 bg-panel/90 px-8 py-6 text-[14px] font-medium text-ink shadow-2xl">
            {t("composer.dropToAttach")}
          </div>
        </div>
      )}

      {notice && (
        <div className="mb-2 flex items-start gap-2 rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-[12px] text-warning">
          <span className="min-w-0 flex-1">{notice}</span>
          <button
            onClick={() => onNotice(null)}
            aria-label={t("composer.notice.dismiss")}
            className="shrink-0 rounded p-0.5"
          >
            <X size={12} />
          </button>
        </div>
      )}

      {chips.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-2">
          {chips.map((a) =>
            a.kind === "citation" ? (
              <CitationBadge
                key={a.id}
                citation={a}
                onChange={onChangeCitation}
                onRemove={() => onRemove(a.id)}
              />
            ) : a.kind === "paste" ? (
              <PastedTextAttachment
                key={a.id}
                attachment={a}
                onRemove={() => onRemove(a.id)}
                onDisplayInChatBox={onDisplayInChatBox}
              />
            ) : (
              <FileChip key={a.id} title={a.path} onRemove={() => onRemove(a.id)}>
                <div className="flex h-[76px] items-center gap-2">
                  <FileIcon size={16} className="shrink-0 text-ink-secondary" />
                  <div className="min-w-0">
                    <div className="truncate text-[12px] text-ink">{a.name}</div>
                    <div className="text-[11px] text-ink-tertiary">{sizeText(a.size)}</div>
                  </div>
                </div>
              </FileChip>
            ),
          )}
        </div>
      )}
    </>
  );
}

export function RoutineReference({ routine, onRemove }: { routine?: Routine; onRemove: () => void }) {
  const schedule = routine && scheduleLabel(routine.schedule);
  const summary = routine?.schedule.type === "cron" ? cronPresetText(routine.schedule) ?? schedule : schedule;
  return <div data-routine-reference className="mx-1 my-2 flex min-w-0 items-center gap-2 rounded-xl bg-accent/10 py-1 pl-3 pr-1 text-[13px]">
    <CalendarClock size={17} className="shrink-0 text-accent" />
    <div className="flex min-w-0 flex-col @min-[24rem]/composer:flex-row @min-[24rem]/composer:gap-3">
      <span className="truncate font-semibold text-ink" title={routine?.name}>{routine?.name ?? t("routines.editor.unavailable")}</span>
      {summary && <span className="truncate text-ink-secondary" title={schedule}>{summary}</span>}
    </div>
    <button type="button" aria-label={t("routines.editor.removeRef")} onClick={onRemove} className="ml-auto shrink-0 rounded-lg p-1.5 text-ink-secondary hover:bg-raised hover:text-ink"><X size={16} /></button>
  </div>;
}

export function ComposerImages({ images, onRemove }: { images: ImageAttachment[]; onRemove: (id: string) => void }) {
  const [preview, setPreview] = useState<PreviewImage | null>(null);
  return <>
    <div data-composer-images className="mb-1 flex min-w-0 gap-2 overflow-x-auto">
      {images.map(image => {
        const src = attachmentImageUrl(image.path) ?? image.previewUrl;
        return <div key={image.id} className="group/thumb relative size-14 shrink-0" title={image.name}>
          <button type="button" disabled={!src} aria-busy={image.uploading || undefined}
            aria-label={t("attach.previewAria", { name: image.name })}
            onClick={() => src && setPreview(previewImage(image.path, image.name) ?? { src, name: image.name })}
            className="block size-full overflow-hidden rounded-[10px] border border-ink/10 bg-composer focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus disabled:cursor-default">
            <img src={src} alt={image.name} className="size-full object-contain" />
            {image.uploading && <span className="absolute bottom-1 left-1 grid size-5 place-items-center rounded-full bg-black/65 text-white">
              <LoaderCircle size={13} className="motion-safe:animate-spin" aria-hidden="true" />
              <span className="sr-only">{t("composer.chip.uploading")}</span>
            </span>}
          </button>
          <button type="button" onClick={() => onRemove(image.id)} aria-label={t("feedback.imageRemove", { name: image.name })}
            className="pointer-events-none absolute end-0.5 top-0.5 grid size-5 place-items-center rounded-full bg-black/60 text-white opacity-0 transition-colors group-hover/thumb:pointer-events-auto group-hover/thumb:opacity-100 hover:bg-black/75 focus-visible:pointer-events-auto focus-visible:opacity-100 touch:pointer-events-auto touch:size-7 touch:opacity-100">
            <X size={14} aria-hidden="true" />
          </button>
        </div>;
      })}
    </div>
    {preview && <AttachmentPreviewDialog image={preview} onClose={() => setPreview(null)} />}
  </>;
}

export function PastedTextAttachment({ attachment, onRemove, onDisplayInChatBox }: {
  attachment: PasteAttachment;
  onRemove: () => void;
  onDisplayInChatBox: (attachment: PasteAttachment) => void;
}) {
  return (
    <div data-pasted-text-attachment title={attachment.text.slice(0, 4000)} className="grid min-h-[68px] w-[472px] min-w-0 max-w-full grid-cols-[20px_minmax(0,1fr)_28px] items-center gap-x-2.5 gap-y-1 rounded-xl bg-ink/[0.04] px-3 py-2.5 @min-[420px]/composer:grid-cols-[20px_minmax(0,1fr)_auto_28px]">
      <FileText size={20} className="col-start-1 row-start-1 text-ink-secondary" aria-hidden="true" />
      <div className="min-w-0">
        <div className="truncate text-[16px] font-medium leading-6 text-ink">{attachment.text.slice(0, 400).replace(/\s+/g, " ").trim()}</div>
        <div className="mt-0.5 truncate text-[14px] leading-5 text-ink-tertiary">{t("composer.chip.pasted")} · {pasteSummaryText(attachment)}</div>
      </div>
      <button type="button" onClick={() => onDisplayInChatBox(attachment)} aria-label={t("composer.chip.displayLabel")}
        className="col-span-2 col-start-2 row-start-2 min-h-8 justify-self-start whitespace-nowrap rounded-md px-1 text-[14px] text-accent-text transition-colors hover:bg-ink/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus/60 @min-[420px]/composer:col-span-1 @min-[420px]/composer:col-start-3 @min-[420px]/composer:row-start-1">
        {t("composer.chip.display")}
      </button>
      <button type="button" onClick={onRemove} aria-label={t("composer.chip.removePasted")}
        className="col-start-3 row-start-1 flex size-7 items-center justify-center rounded-md text-ink-tertiary transition-colors hover:bg-ink/[0.06] hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus/60 @min-[420px]/composer:col-start-4">
        <X size={14} aria-hidden="true" />
      </button>
    </div>
  );
}

function FileChip({
  children,
  title,
  onRemove,
}: {
  children: React.ReactNode;
  title: string;
  onRemove: () => void;
}) {
  return (
    <div
      title={title}
      className={cn(
        "group relative w-[172px] rounded-xl border border-hairline/40 bg-raised px-2.5 py-2",
        "transition-colors hover:border-hairline",
      )}
    >
      {children}
      <div className="mt-1 flex items-center gap-1">
        <FileIcon size={11} className="text-ink-tertiary" />
        <span className="rounded border border-hairline/60 px-1 py-px text-[10px] font-medium tracking-wide text-ink-secondary">
          {t("composer.chip.file")}
        </span>
      </div>
      {/* Not `hidden`: that would take the only way to remove a chip out of the keyboard's reach. */}
      <button
        onClick={onRemove}
        aria-label={t("composer.chip.removeFile")}
        className="absolute -right-1.5 -top-1.5 flex size-5 items-center justify-center rounded-full border border-hairline/60 bg-panel text-ink-secondary opacity-0 transition-opacity hover:text-ink focus-visible:opacity-100 group-hover:opacity-100 touch:opacity-100"
      >
        <X size={11} />
      </button>
    </div>
  );
}
