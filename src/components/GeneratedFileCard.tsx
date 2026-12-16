import { Check, Download, Eye, LoaderCircle, RotateCcw } from "lucide-react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { OutsideWorkspaceFile, saveFailureText, useLocalFileSave, type MessageAttachmentContext } from "./AttachmentPreview";
import { chipNameAction, SaveIconButton, useHtmlPreview } from "./HtmlFilePreview";
import { FilePreviewButton } from "./FilePreviewButton";
import type { GalleryFile } from "./AttachmentGallery";

function fileSize(bytes: number) {
  const units = ["B", "kB", "MB", "GB"];
  let index = 0;
  while (bytes >= 1000 && index < units.length - 1) {
    index++;
    bytes /= 1000;
  }
  return Number(bytes.toFixed(bytes < 10 ? 1 : 0)) + " " + units[index];
}

function FileIcon({ type }: { type: string }) {
  const sheet = /^(CSV|TSV|XLSX?|ODS)$/.test(type);
  const slides = /^(PPTX?|ODP)$/.test(type);
  const color = type === "PDF" ? "#f32e43" : sheet ? "#11b976" : slides ? "#ed7627"
    : /^(DOCX?|ODT)$/.test(type) ? "#3578e5" : "#89919d";
  return <svg aria-hidden="true" width="40" height="48" viewBox="0 0 40 48" className="shrink-0 drop-shadow-sm">
    <rect x="2" y="1" width="36" height="46" rx="7" fill="#fff" stroke="#dedede" />
    {sheet ? <path d="M2 9h36M2 15h36M2 21h36M2 27h36M14 1v32M26 1v32" stroke="#dedede" />
      : slides ? <><rect x="7" y="7" width="26" height="19" rx="2" fill="#eee" /><path d="m17 12 8 5-8 5z" fill="#b9b9b9" /></>
      : <g fill="#d6d6d6">
        <rect x="7" y="6" width="26" height="4" rx="2" />
        <rect x="7" y="14" width={type === "PDF" ? 12 : 26} height="4" rx="2" />
        <rect x="7" y="22" width={type === "PDF" ? 12 : 19} height="4" rx="2" />
        {type === "PDF" && <rect x="22" y="14" width="11" height="12" rx="2" />}
      </g>}
    <path d="M2 33h36v7a7 7 0 0 1-7 7H9a7 7 0 0 1-7-7z" fill={color} />
  </svg>;
}

export function GeneratedFileCard({ file, message }: { file: GalleryFile; message: MessageAttachmentContext }) {
  const save = useLocalFileSave(file.path, file.name, message);
  const preview = useHtmlPreview(file.path, file.name, message, file.shownPath);
  const failed = save.state === "failed";
  const extension = file.name.match(/^.+(\.[a-z\d]{1,12})$/i)?.[1] ?? "";
  const type = extension.slice(1).toUpperCase();
  const size = file.bytes;
  const metadata = typeof size === "number" && Number.isSafeInteger(size) && size >= 0 ? fileSize(size) : type || t("attach.file");
  const Action = preview.opens ? Eye : save.state === "saving" ? LoaderCircle : save.state === "saved" ? Check : failed && save.retryable ? RotateCcw : Download;
  return <div data-generated-file className="min-w-0 w-[360px] max-w-full text-ink-secondary">
    <div className="group/file flex min-h-[78px] items-center gap-1 rounded-[22px] border border-ink/10 bg-composer pe-3 shadow-[0_3px_12px_rgb(0_0_0/0.045)] transition-colors hover:border-ink/20">
      <button type="button" {...chipNameAction(preview, save, file.name, save.retryable)}
        title={save.state === "saved" && save.savedTo ? t("attach.savedTo", { path: save.savedTo }) : file.name}
        className="flex min-w-0 flex-1 items-center gap-3 self-stretch rounded-[21px] py-3.5 ps-4 pe-1 text-start focus-visible:outline-2 focus-visible:outline-focus disabled:cursor-wait">
        <FileIcon type={type} />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span dir="auto" className="flex min-w-0 text-[15px] leading-[21px] font-medium text-ink [unicode-bidi:isolate]">
            <span className="truncate">{extension ? file.name.slice(0, -extension.length) : file.name}</span>
            {extension && <span className="max-w-[55%] shrink-0 truncate" dir="ltr">{extension}</span>}
          </span>
          <span className="truncate text-[13px] leading-[18px] tabular-nums">{metadata}</span>
        </span>
        <Action size={15} aria-hidden="true" className={cn("shrink-0", !preview.opens && save.state === "saving" && "animate-spin",
          !preview.opens && save.state === "saved" && "text-success", failed && !preview.opens && "text-danger",
          save.state === "idle" && "opacity-0 transition-opacity group-hover/file:opacity-100 group-focus-within/file:opacity-100 touch:opacity-100")} />
      </button>
      {preview.opens ? <SaveIconButton name={file.name} save={save} retryable={save.retryable} />
        : <FilePreviewButton path={file.path} shownPath={file.shownPath} name={file.name} message={message} />}
      {preview.dialog}
    </div>
    {failed && <div role="alert" className="mt-1 px-3 text-[12px] text-danger [overflow-wrap:anywhere]">
      {saveFailureText(save)}
      {save.outsideWorkspace && <OutsideWorkspaceFile filePath={file.shownPath ?? file.path} />}
    </div>}
    {(save.state === "saving" || save.state === "saved") && <span role="status" className="sr-only">
      {t(save.state === "saving" ? "attach.downloading" : "attach.downloaded")}
    </span>}
  </div>;
}
