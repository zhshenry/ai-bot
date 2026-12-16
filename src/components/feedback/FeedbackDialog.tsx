import { useEffect, useRef, useState, type ClipboardEvent } from "react";
import { ArrowRight, Check, ChevronRight, Clipboard, Download, ImagePlus, Plus, RefreshCw, Send, X } from "lucide-react";
import { t } from "@/lib/i18n";
import { randomUuid } from "@/lib/random-uuid";
import { Select } from "../Select";
import { SettingsDialog } from "../settings/SettingsDialog";
import { feedbackImageBytes, feedbackImageLimit, feedbackImageProblem, feedbackImageType } from "../../../shared/feedback-images.mjs";
import type { FeedbackDelivery, FeedbackImageContent, FeedbackImageUpload, FeedbackMode, FeedbackRecord } from "../../../shared/feedback.mjs";
import { WelinkCliControls } from "../WelinkCliControls";
import { WelinkLoginPanel } from "./WelinkLoginPanel";
import { useWelinkLogin } from "./use-welink-login";
import "./feedback.css";

type ImageDraft = FeedbackImageUpload & { key: string; url: string };
type Thumbnail = { name: string; label: string; bytes: number; url: string };

function deliveryStatus(delivery?: FeedbackDelivery) {
  if (!delivery) return t("feedback.detecting");
  if (delivery.channel === "welink") return t("feedback.statusIntranet");
  if (delivery.channel === "online") return t(delivery.mode === "auto" ? "devicesPage.environment.public" : "feedback.statusOnline");
  return t(delivery.mode === "auto" ? "devicesPage.environment.unknown" : "feedback.statusOffline");
}

export function feedbackRecordLabel(record: FeedbackRecord): string {
  if (record.status === "local" && record.handoff) return t(record.handoff.state === "sent" ? "feedback.summarySent" : record.handoff.state === "unconfirmed" || record.handoff.state === "sending" ? "feedback.summaryUnknown" : "feedback.packageSaved");
  if (record.status === "local") return t("feedback.local");
  if (record.status === "pending") return t(record.error ? "feedback.deliveryUnknown" : "feedback.pending");
  if (record.status === "failed") return t("feedback.forwardFailed");
  if (record.progress === "resolved" && record.fixVersion) return t("feedback.resolved", { version: record.fixVersion });
  if (record.progress === "in-progress") return t("feedback.inProgress");
  if (record.progress === "waiting-release") return t("feedback.waitingRelease");
  if (record.progress === "closed") return t("feedback.closed");
  return t("feedback.submitted");
}

function imageUrl(data: Uint8Array, type: string): string {
  return URL.createObjectURL(new Blob([new Uint8Array(data)], { type }));
}

async function bitmapToPng(data: Uint8Array): Promise<Uint8Array> {
  const bitmap = await createImageBitmap(new Blob([new Uint8Array(data)], { type: "image/bmp" }));
  try {
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width; canvas.height = bitmap.height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("feedback.imageBitmap");
    context.drawImage(bitmap, 0, 0);
    const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(new Error("feedback.imageBitmap")), "image/png"));
    return new Uint8Array(await blob.arrayBuffer());
  } finally { bitmap.close(); }
}

export function FeedbackDialog({ onClose }: { onClose: () => void }) {
  const bridge = window.ogb?.feedback;
  const [page, setPage] = useState<"draft" | "preview" | "history">("draft");
  const [description, setDescription] = useState("");
  const [drafts, setDrafts] = useState<ImageDraft[]>([]);
  const [records, setRecords] = useState<FeedbackRecord[]>([]), [record, setRecord] = useState<FeedbackRecord>();
  const [savedImages, setSavedImages] = useState<Thumbnail[]>([]), [imageError, setImageError] = useState("");
  const [delivery, setDelivery] = useState<FeedbackDelivery>(), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const welinkLogin = useWelinkLogin(bridge, delivery?.cliPath, delivery?.channel === "welink");
  const [notice, setNotice] = useState(""), [viewer, setViewer] = useState<Thumbnail>(), [closing, setClosing] = useState(false);
  const picker = useRef<HTMLInputElement>(null), input = useRef<HTMLTextAreaElement>(null), body = useRef<HTMLDivElement>(null), continueButton = useRef<HTMLButtonElement>(null);
  const gate = useRef(false), alive = useRef(true), draftRef = useRef(drafts), urls = useRef(new Set<string>());
  const previousImage = useRef<string | undefined>(undefined);
  const deliveryVersion = useRef(0);
  const readDelivery = async (action: () => Promise<FeedbackDelivery>) => {
    const generation = ++deliveryVersion.current, next = await action();
    if (alive.current && generation === deliveryVersion.current) setDelivery(next);
  };
  const recordId = record?.payload.feedbackId, recordImageCount = record?.attachments?.length ?? 0;
  const confirming = page === "preview" && record?.status === "local" && (!record.handoff || record.handoff.state === "saved");
  const editable = page === "draft";
  const update = (value: FeedbackRecord) => { setRecord(value); setRecords(items => [value, ...items.filter(item => item.payload.feedbackId !== value.payload.feedbackId)]); };
  const keepDrafts = (value: ImageDraft[]) => { draftRef.current = value; setDrafts(value); };
  const trackUrl = (data: Uint8Array, type: string) => { const url = imageUrl(data, type); urls.current.add(url); return url; };
  const releaseDrafts = () => { for (const image of draftRef.current) { URL.revokeObjectURL(image.url); urls.current.delete(image.url); } keepDrafts([]); };
  const run = async (action: () => Promise<void>) => {
    if (gate.current) return;
    gate.current = true; setBusy(true); setError(""); setNotice("");
    try { await action(); }
    catch (cause) {
      if (alive.current) {
        const message = cause instanceof Error ? cause.message : "";
        const keys = ["feedback.imageInvalid", "feedback.imageSize", "feedback.imageBitmap", "feedback.networkChanged", "welinkCli.invalid", "welinkLogin.busy", "welinkLogin.noUrl"] as const;
        const key = keys.find(value => message.includes(value));
        setError(t(key ?? "feedback.failed"));
      }
    } finally { gate.current = false; if (alive.current) setBusy(false); }
  };
  useEffect(() => {
    alive.current = true;
    const tracked = urls.current;
    return () => { alive.current = false; for (const url of tracked) URL.revokeObjectURL(url); tracked.clear(); };
  }, []);
  useEffect(() => {
    if (!bridge) return;
    let active = true;
    void bridge.list().then(value => { if (active) setRecords(value); }, () => { if (active) setError(t("feedback.failed")); });
    const generation = ++deliveryVersion.current;
    void bridge.delivery().then(value => { if (active && generation === deliveryVersion.current) setDelivery(value); }, () => { if (active && generation === deliveryVersion.current) setError(t("feedback.failed")); });
    return () => { active = false; };
  }, [bridge]);
  const installPhase = delivery?.cliInstall?.phase;
  const installing = ["checking", "downloading", "verifying"].includes(installPhase ?? "");
  const watchNetwork = (editable || confirming) && delivery?.mode === "auto" && !welinkLogin.active && !busy && !installing;
  useEffect(() => {
    if (!bridge || !watchNetwork) return;
    const poll = () => {
      if (!document.hidden && !gate.current) void readDelivery(() => bridge.delivery()).catch(() => {});
    };
    const recheck = () => {
      if (!gate.current) void readDelivery(() => bridge.delivery(true)).catch(() => {});
    };
    const timer = setInterval(poll, 5000);
    window.addEventListener("focus", poll);
    window.addEventListener("online", recheck);
    window.addEventListener("offline", recheck);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", poll);
      window.removeEventListener("online", recheck);
      window.removeEventListener("offline", recheck);
    };
  }, [bridge, watchNetwork]);
  useEffect(() => {
    if (!bridge || !installing) return;
    const timer = setInterval(() => { void readDelivery(() => bridge.delivery()).catch(() => {}); }, 1000);
    return () => clearInterval(timer);
  }, [bridge, installing]);
  useEffect(() => {
    setSavedImages([]); setImageError("");
    if (!bridge || !recordId || !recordImageCount) return;
    let active = true;
    const created: string[] = [];
    void bridge.images(recordId).then(files => {
      if (!active) return;
      setSavedImages(files.map(file => {
        const url = imageUrl(file.data, file.type); created.push(url);
        return { name: file.name, label: file.label, bytes: file.bytes, url };
      }));
    }, () => { if (active) setImageError(t("feedback.imageLoad")); });
    return () => { active = false; created.forEach(url => URL.revokeObjectURL(url)); };
  }, [bridge, recordId, recordImageCount]);
  useEffect(() => {
    if (!viewer && previousImage.current) {
      const thumbnail = [...body.current?.querySelectorAll<HTMLButtonElement>("[data-image-name]") ?? []].find(item => item.dataset.imageName === previousImage.current);
      previousImage.current = undefined;
      if (thumbnail) { thumbnail.focus(); return; }
    }
    if (closing) continueButton.current?.focus();
    else if (editable && !viewer) input.current?.focus();
    else body.current?.focus();
  }, [page, viewer, closing, editable]);

  const addFiles = (files: File[], source: "file" | "paste") => void run(async () => {
    const accepted = [...draftRef.current], errors: string[] = [];
    for (const file of files) {
      if (accepted.length >= feedbackImageLimit) { errors.push(`${file.name}: ${t("feedback.imageCountLimit")}`); continue; }
      if (file.size > feedbackImageBytes) { errors.push(`${file.name}: ${t("feedback.imageSize")}`); continue; }
      let data: Uint8Array = new Uint8Array(await file.arrayBuffer());
      if (source === "paste" && data[0] === 0x42 && data[1] === 0x4d) {
        try { data = await bitmapToPng(data); } catch { errors.push(t("feedback.imageBitmap")); continue; }
      }
      const problem = feedbackImageProblem(data, accepted.length);
      if (problem) { errors.push(`${file.name}: ${t(problem === "size" ? "feedback.imageSize" : problem === "empty" ? "feedback.imageEmpty" : "feedback.imageType")}`); continue; }
      if (!alive.current) return;
      accepted.push({ key: randomUuid(), name: file.name, source, data, url: trackUrl(data, feedbackImageType(data)!) });
    }
    if (alive.current) { keepDrafts(accepted); setImageError(errors.join(" ")); }
  });
  const paste = (event: ClipboardEvent<HTMLDivElement>) => {
    if (!editable || busy) return;
    const isImage = (file: File) => file.type.startsWith("image/") || /\.(png|jpe?g|webp|gif|bmp)$/i.test(file.name);
    const files = [...event.clipboardData.files].filter(isImage);
    const incoming = files.length ? files : [...event.clipboardData.items].flatMap(item => { const file = item.kind === "file" ? item.getAsFile() : null; return file && isImage(file) ? [file] : []; });
    if (incoming.length) { event.preventDefault(); addFiles(incoming, "paste"); }
  };
  const prepare = async () => {
    if (!bridge || !description.trim()) return;
    if (record?.status === "local" && !record.handoff && description.trim() === record.payload.description) {
      const previous = record.attachments?.length ? await bridge.images(record.payload.feedbackId) : [];
      if (previous.length === draftRef.current.length && previous.every((image, index) => image.label === draftRef.current[index].name && image.data.length === draftRef.current[index].data.length && image.data.every((value, offset) => value === draftRef.current[index].data[offset]))) {
        releaseDrafts(); setDescription(""); setPage("preview"); setImageError(""); return;
      }
    }
    const value = await bridge.prepare(description, "settings/app", draftRef.current.map(({ name, source, data }) => ({ name, source, data })));
    if (!alive.current) return;
    releaseDrafts(); setDescription(""); update(value); setPage("preview"); setImageError("");
  };
  const back = () => void run(async () => {
    if (!bridge || !record) return;
    const files: FeedbackImageContent[] = record.attachments?.length ? await bridge.images(record.payload.feedbackId) : [];
    if (!alive.current) return;
    releaseDrafts();
    keepDrafts(files.map(file => ({ key: randomUuid(), name: file.label, source: "file", data: file.data, url: trackUrl(file.data, file.type) })));
    setDescription(record.payload.description); setPage("draft"); setImageError("");
  });
  const close = () => {
    if (gate.current) return;
    if (viewer) { setViewer(undefined); return; }
    if (closing) { setClosing(false); return; }
    if (description.trim() || drafts.length) setClosing(true); else onClose();
  };
  const send = () => void run(async () => {
    if (!bridge || !record || !delivery) return;
    deliveryVersion.current++;
    const current = await bridge.delivery(); setDelivery(current);
    if (current.channel !== delivery.channel) throw new Error("feedback.networkChanged");
    update(await bridge.send(record.payload.feedbackId, current.channel));
  });
  const imageThumbs: Thumbnail[] = editable ? drafts.map(image => ({ name: image.key, label: image.name, bytes: image.data.length, url: image.url })) : savedImages;
  const count = editable ? drafts.length : recordImageCount;
  const viewImage = (image: Thumbnail) => { previousImage.current = image.name; setViewer(image); };
  const missingImages = !editable && recordImageCount > 0 && savedImages.length !== recordImageCount;
  const canSupplement = !!record?.attachments?.length && record.status === "submitted" && (!record.images || record.images.status === "failed");
  const sendDisabled = busy || missingImages || !delivery || delivery.channel === "unavailable" || delivery.channel === "welink" && (!delivery.cliAvailable || welinkLogin.state.phase !== "ready");
  const imageStatus = record?.images?.status;
  const title = viewer ? t("feedback.imagePreview") : closing ? t("feedback.keepDraftTitle") : page === "history" ? t("feedback.history") : confirming ? t("feedback.confirm") : t("sidebar.menu.feedback");

  const footer = !bridge ? undefined : viewer ? <button type="button" className="ui-button" onClick={() => setViewer(undefined)}>{t("feedback.backToFeedback")}</button> : closing ? <>
    <button ref={continueButton} type="button" className="ui-button" onClick={() => { setClosing(false); setPage("draft"); }}>{t("feedback.keepEditing")}</button>
    <button type="button" className="ui-button" onClick={onClose}>{t("feedback.discard")}</button>
    <button type="button" className="ui-button feedback-primary" disabled={busy || !description.trim()} onClick={() => void run(async () => { await prepare(); onClose(); })}>{t("feedback.keepDraft")}</button>
  </> : page === "history" ? <button type="button" className="ui-button feedback-primary" onClick={() => { setPage("draft"); setRecord(undefined); }}>{t("feedback.new")}</button> : editable ? <button type="button" className="ui-button feedback-primary" disabled={busy || !description.trim()} onClick={() => void run(prepare)}>{t("feedback.preview")}<ArrowRight size={14} /></button> : confirming ? <div className="feedback-footer-row">
    <button type="button" className="ui-button feedback-back" disabled={busy} onClick={back}>{t("feedback.back")}</button>
    <button type="button" className="ui-button feedback-primary" disabled={busy || delivery?.channel !== "unavailable" && sendDisabled} onClick={delivery?.channel === "unavailable" ? onClose : send}>{busy ? <RefreshCw className="animate-spin" size={14} /> : <Send size={14} />}{t(delivery?.channel === "unavailable" ? "feedback.keepDraft" : delivery?.channel === "welink" ? "feedback.sendSummary" : "feedback.send")}</button>
  </div> : <div className="feedback-footer-row"><button type="button" className="ui-button feedback-back" disabled={busy} onClick={() => void run(async () => { if (record && await bridge.export(record.payload.feedbackId)) setNotice(t("feedback.exported")); })}><Download size={14} />{t("feedback.export")}</button>
    <button type="button" className="ui-button feedback-primary" disabled={busy} onClick={() => void run(async () => { if (record) update(await (canSupplement || record.status === "pending" && record.error ? bridge.send(record.payload.feedbackId, "online") : bridge.refresh(record.payload.feedbackId))); })}><RefreshCw size={14} />{t(canSupplement ? "feedback.retryImages" : record?.status === "pending" && record.error ? "feedback.retry" : "feedback.refresh")}</button>
  </div>;

  return <SettingsDialog title={title} onClose={close} busy={busy} footer={footer}>
    <div className="feedback-panel" data-preview={confirming || undefined} ref={body} tabIndex={-1} onPasteCapture={paste}>
      {!bridge ? <p className="feedback-muted">{t("feedback.desktopOnly")}</p> : viewer ? <div className="feedback-viewer"><img src={viewer.url} alt={viewer.label} /><p className="feedback-muted">{viewer.label} · {(viewer.bytes / 1024).toFixed(0)} KB</p></div> : closing ? <p className="feedback-muted">{t("feedback.draftNotice")}</p> : <>
        {!confirming && <div className="feedback-tabs" role="tablist" aria-label={t("sidebar.menu.feedback")}><button type="button" role="tab" aria-selected={page !== "history"} disabled={busy} onClick={() => setPage("draft")}>{t("feedback.new")}</button><button type="button" role="tab" aria-selected={page === "history"} disabled={busy} onClick={() => setPage("history")}>{t("feedback.history")}</button></div>}
        {page === "history" ? <div className="feedback-history">{records.length ? records.map(item => <button type="button" key={item.payload.feedbackId} disabled={busy} onClick={() => { update(item); setPage("preview"); }}><span>{item.payload.description}</span><small>{new Date(item.createdAt).toLocaleString(document.documentElement.lang)} · {feedbackRecordLabel(item)}</small><ChevronRight size={14} /></button>) : <p className="feedback-muted">{t("feedback.emptyHistory")}</p>}</div> : <>
          {editable ? <><p className="feedback-muted">{t("feedback.privacy")}</p><section><div className="feedback-label"><label htmlFor="feedback-description">{t("feedback.description")}</label><span>{description.length} / 4000</span></div><textarea ref={input} id="feedback-description" value={description} disabled={busy} maxLength={4000} rows={4} placeholder={t("feedback.placeholder")} onChange={event => setDescription(event.target.value)} /></section></> : record && <>{!confirming && <p className="feedback-record-state" role="status">{feedbackRecordLabel(record)}</p>}<section className="feedback-problem"><div className="feedback-label">{t("feedback.problem")}</div><p>{record.payload.description}</p></section></>}
          {(editable || count > 0) && <section className="feedback-attachments"><div className="feedback-label"><span>{t(editable ? "feedback.imagesOptional" : "feedback.images")}</span><span>{editable ? `${count} / 5` : t("feedback.imageCount", { count })}</span></div>
            <div className="feedback-thumbnails">{imageThumbs.map(image => <figure key={image.name}><button type="button" className="feedback-thumbnail" data-image-name={image.name} title={`${image.label} · ${(image.bytes / 1024).toFixed(0)} KB`} aria-label={`${t("feedback.imagePreview")} ${image.label}`} onClick={() => viewImage(image)}><img src={image.url} alt={image.label} /></button>{editable && <button type="button" className="feedback-remove" disabled={busy} aria-label={t("feedback.imageRemove", { name: image.label })} onClick={() => { const imageDraft = draftRef.current.find(item => item.key === image.name); if (imageDraft) { URL.revokeObjectURL(imageDraft.url); urls.current.delete(imageDraft.url); } keepDrafts(draftRef.current.filter(item => item.key !== image.name)); }}><X size={12} /></button>}<figcaption title={image.label}>{image.label}</figcaption></figure>)}
              {editable && drafts.length < feedbackImageLimit && <button type="button" className={`feedback-add ${!count ? "feedback-add-empty" : ""}`} disabled={busy} onClick={() => picker.current?.click()}>{count ? <Plus size={20} /> : <ImagePlus size={20} />}<span>{t(!count ? "feedback.addOrPaste" : "feedback.addImages")}</span></button>}
            </div>
            {editable && <p className="feedback-hint">{t("feedback.imageFormats")}</p>}{count > 0 && <p className="feedback-hint">{t("feedback.imagePrivacy")}</p>}
            {(imageError || missingImages) && <p role="alert" className="feedback-error">{imageError || t("feedback.imageLoad")}</p>}
            <input ref={picker} type="file" hidden multiple accept="image/png,image/jpeg,image/webp,image/gif" onChange={event => { const files = [...event.target.files ?? []]; event.target.value = ""; if (files.length) addFiles(files, "file"); }} />
          </section>}
          {(editable || confirming) && <div className="feedback-meta"><div className="feedback-route"><label htmlFor="feedback-route">{t("feedback.route")}</label><Select size="sm" id="feedback-route" value={delivery?.mode ?? "auto"} disabled={busy || !delivery} onChange={event => void run(async () => readDelivery(() => bridge.setMode(event.target.value as FeedbackMode)))}><option value="auto">{t("feedback.auto")}</option><option value="online">{t("feedback.online")}</option><option value="intranet">{t("feedback.intranet")}</option></Select><span className="feedback-channel" role="status"><span data-online={delivery?.channel !== "unavailable" && !!delivery || undefined} />{deliveryStatus(delivery)}</span><button type="button" className="ui-icon-button" disabled={busy} title={t("feedback.recheck")} aria-label={t("feedback.recheck")} onClick={() => void run(async () => readDelivery(() => bridge.delivery(true)))}><RefreshCw size={14} /></button></div>
            {delivery?.channel === "welink" && <details className="feedback-tool-details" open={!delivery.cliAvailable || delivery.cliSelectedPath !== undefined && delivery.cliSelectedPath !== delivery.cliPath || delivery.cliInstall?.phase === "error" || undefined}><summary tabIndex={0}>{t("welinkCli.toolDetails")}</summary><WelinkCliControls path={delivery.cliPath} selectedPath={delivery.cliSelectedPath} busy={busy || welinkLogin.active} choose={() => void run(() => readDelivery(() => bridge.chooseCli()))} reset={() => void run(() => readDelivery(() => bridge.resetCli()))} install={() => void run(() => readDelivery(() => bridge.installCli()))} installation={delivery.cliInstall} /></details>}
            {delivery?.channel === "welink" && delivery.cliAvailable && <WelinkLoginPanel state={welinkLogin.state} busy={busy} installing={installing} login={restart => void run(() => welinkLogin.action(() => bridge.login(restart)))} check={() => void run(() => welinkLogin.action(() => bridge.checkLogin()))} cancel={() => void welinkLogin.action(() => bridge.cancelLogin()).catch(() => setError(t("feedback.failed")))} browser={() => void run(() => bridge.openLoginUrl())} terminal={() => void run(() => welinkLogin.action(() => bridge.openLoginTerminal()))} />}
            {delivery?.channel === "welink" && <details className="feedback-handoff"><summary tabIndex={0}>{t("feedback.manualOptions")}</summary><p className="feedback-hint">{t(count ? "feedback.handoffImages" : "feedback.handoffText")}</p><button type="button" className="ui-button" disabled={busy || !record} onClick={() => void run(async () => { if (!record) return; const result = await bridge.copyWelink(record.payload.feedbackId); update(result.record); setNotice(t(result.opened ? "feedback.manualOpened" : "feedback.manualCopied")); })}><Clipboard size={13} />{t("feedback.manual")}</button></details>}
          </div>}
          {!editable && record && <>{record.attachments?.length && !confirming ? <div className="feedback-delivery"><span>{t("feedback.images")}</span><span role="status">{t(imageStatus === "submitted" ? "feedback.imagesUploaded" : imageStatus === "pending" ? "feedback.imagesForwarding" : imageStatus === "failed" ? "feedback.imagesFailed" : imageStatus === "expired" ? "feedback.imagesExpired" : "feedback.imagesUnknown")}</span>{record.images && <p className="feedback-hint">{t("feedback.imagesUntil", { date: new Date(record.images.expiresAt).toLocaleDateString(document.documentElement.lang) })}</p>}</div> : null}
            <details className="feedback-details"><summary><ChevronRight size={13} />{t("feedback.details")}</summary><p className="feedback-id">{record.payload.feedbackId}</p><pre>{JSON.stringify(record.payload, null, 2)}</pre><div className="feedback-detail-actions"><button type="button" className="ui-button" disabled={busy} onClick={() => void run(async () => { await bridge.copy(record.payload.feedbackId); setNotice(t("feedback.copied")); })}><Clipboard size={13} />{t("feedback.copy")}</button><button type="button" className="ui-button" disabled={busy} onClick={() => void run(async () => { if (await bridge.export(record.payload.feedbackId)) setNotice(t("feedback.exported")); })}><Download size={13} />{t("feedback.export")}</button></div>{record.handoff && <p className="feedback-hint">{record.handoff.packagePath}</p>}</details>
            {record.error && <p role="alert" className="feedback-error">{t(record.error === "feedback.imageServerLimit" || record.error === "feedback.imageStorageFull" ? record.error : "feedback.receiptError")}</p>}{record.handoff?.error && <p role="alert" className="feedback-error">{t("feedback.handoffError")}</p>}
          </>}
        </>}
        {error && <p role="alert" className="feedback-error">{error}</p>}{notice && <p role="status" className="feedback-hint"><Check size={13} />{notice}</p>}
      </>}
    </div>
  </SettingsDialog>;
}
