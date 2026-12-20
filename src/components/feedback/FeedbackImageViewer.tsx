import { useRef, useState, type PointerEvent } from "react";
import { t } from "@/lib/i18n";
import { feedbackImageBytes } from "../../../shared/feedback-images.mjs";

type Point = { x: number; y: number };
type Box = { left: number; top: number; width: number; height: number };

export function FeedbackImageViewer({ url, label, bytes, apply }: {
  url: string; label: string; bytes: number; apply?: (data: Uint8Array) => void;
}) {
  const image = useRef<HTMLImageElement>(null);
  const start = useRef<Point | null>(null);
  const [boxes, setBoxes] = useState<Box[]>([]);
  const [current, setCurrent] = useState<Box>();
  const [error, setError] = useState("");
  const point = (event: PointerEvent) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const clamp = (n: number) => Math.max(0, Math.min(1, n));
    return { x: clamp((event.clientX - rect.left) / rect.width), y: clamp((event.clientY - rect.top) / rect.height) };
  };
  const draw = (event: PointerEvent, done: boolean) => {
    if (!start.current) return;
    const { x, y } = point(event);
    const box = { left: Math.min(x, start.current.x), top: Math.min(y, start.current.y),
      width: Math.abs(x - start.current.x), height: Math.abs(y - start.current.y) };
    if (!done) { setCurrent(box); return; }
    if (box.width && box.height) setBoxes(items => [...items, box]);
    start.current = null;
    setCurrent(undefined);
  };
  const save = async () => {
    const img = image.current;
    if (!img || !apply || !boxes.length) return;
    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth; canvas.height = img.naturalHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) { setError(t("feedback.imageInvalid")); return; }
    ctx.drawImage(img, 0, 0);
    ctx.fillStyle = "#161616";
    for (const box of boxes) {
      ctx.fillRect(Math.floor(box.left * canvas.width), Math.floor(box.top * canvas.height),
        Math.ceil(box.width * canvas.width) + 1, Math.ceil(box.height * canvas.height) + 1);
    }
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/png"));
    if (!blob || blob.size > feedbackImageBytes) { setError(t("feedback.imageSize")); return; }
    apply(new Uint8Array(await blob.arrayBuffer()));
  };
  return <div className="feedback-viewer">
    <div className="feedback-mask" data-edit={!!apply}
      onPointerDown={event => {
        if (!apply || !event.isPrimary || event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId); start.current = point(event);
      }} onPointerMove={event => draw(event, false)} onPointerUp={event => draw(event, true)}
      onPointerCancel={() => { start.current = null; setCurrent(undefined); }}>
      <img ref={image} src={url} alt={label} draggable={false} />
      {(current ? [...boxes, current] : boxes).map((box, i) => <span key={i} style={{ left: box.left * 100 + "%", top: box.top * 100 + "%", width: box.width * 100 + "%", height: box.height * 100 + "%" }} />)}
    </div>
    <p className="feedback-muted">{label} · {(bytes / 1024).toFixed(0)} KB</p>
    {apply && <p className="feedback-hint">{t("feedback.maskHint")}</p>}
    {!!boxes.length && <div className="feedback-detail-actions">
      <button type="button" className="ui-button" onClick={() => { setBoxes(boxes.slice(0, -1)); setError(""); }}>{t("feedback.undoMask")}</button>
      <button type="button" className="ui-button" onClick={() => void save()}>{t("feedback.applyMask")}</button>
    </div>}
    {error && <p role="alert" className="feedback-error">{error}</p>}
  </div>;
}
