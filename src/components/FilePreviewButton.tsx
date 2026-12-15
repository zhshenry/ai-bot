import type { MessageAttachmentContext } from "./AttachmentPreview";
import { HtmlFileButton, isHtmlFile } from "./HtmlFilePreview";
import { TableFileButton } from "./TableFilePreview";

export function FilePreviewButton({ path, shownPath, name, message, open, onOpenChange }: { path: string; shownPath?: string; name: string; message: MessageAttachmentContext; open?: boolean; onOpenChange?: (open: boolean) => void }) {
  if (isHtmlFile(name) || isHtmlFile(path)) return <HtmlFileButton path={path} shownPath={shownPath} name={name} message={message} />;
  return <TableFileButton path={path} shownPath={shownPath} name={name} message={message} open={open} onOpenChange={onOpenChange} />;
}
