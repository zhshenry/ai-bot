import { useEffect, useRef, useState, type ClipboardEvent } from "react";
import { ArrowLeft, ArrowRight, Check, ChevronDown, ChevronLeft, ChevronRight, Clipboard, CloudUpload, Download, FolderDown, History, ImagePlus, MessageCircle, QrCode, RefreshCw, Save, Send, ShieldCheck, X } from "lucide-react";
import { t } from "@/lib/i18n";
import { feedbackSnapshot } from "@/lib/feedback-events";
import { randomUuid } from "@/lib/random-uuid";
import { Select } from "../Select";
import { SettingsDialog } from "../settings/SettingsDialog";
import { feedbackImageBytes, feedbackImageLimit, feedbackImageProblem, feedbackImageType } from "../../../shared/feedback-images.mjs";
import type { FeedbackDelivery, FeedbackImageContent, FeedbackImageUpload, FeedbackMode, FeedbackRecord } from "../../../shared/feedback.mjs";
import { WelinkCliControls } from "../WelinkCliControls";
import { FeedbackImageViewer } from "./FeedbackImageViewer";
import { WelinkLoginPanel } from "./WelinkLoginPanel";
import { useWelinkLogin } from "./use-welink-login";
import "./feedback.css";

type ImageDraft = FeedbackImageUpload & { key: string; url: string };
type Thumbnail = { name: string; label: string; bytes: number; url: string };

function FeedbackRoute({ delivery, checking, busy, locked, change, recheck }: {
  delivery?: FeedbackDelivery; checking: boolean; busy: boolean; locked?: boolean; change(mode: FeedbackMode): void; recheck(): void;
}) {
  const channel = checking ? undefined : delivery?.channel;
  const available = channel === "online" || channel === "welink" && delivery?.company;
  const Icon = channel === "online" ? CloudUpload : channel === "welink" ? MessageCircle : FolderDown;
  const method = t(channel === "online" ? "feedback.online" : channel === "welink" ? "feedback.intranet" : "feedback.localOnly");
  const time = available && delivery?.checkedAt && new Date(delivery.checkedAt).toLocaleTimeString(document.documentElement.lang, { hour: "2-digit", minute: "2-digit", hour12: false });
  return <div className="feedback-route">
    {channel && <div className="feedback-method">
      <Icon size={16} />{method}{!locked && <><ChevronDown size={14} />
      <Select size="sm" id="feedback-route" aria-label={`${t("feedback.route")} · ${method}`} value={delivery?.mode} disabled={busy} onChange={event => change(event.target.value as FeedbackMode)}>
        <option value="auto">{t("feedback.auto")}</option>
        <option value="online">{t("feedback.online")}</option>
        <option value="intranet">{t("feedback.intranet")}</option>
      </Select></>}
    </div>}
    <div className="feedback-status">
      <span className="feedback-channel" role="status" aria-busy={checking}>
        <span data-online={checking ? undefined : !!available} />
        {t(checking ? "feedback.detecting" : available ? "feedback.statusOnline" : "feedback.statusOffline")}{time && ` · ${time}`}
      </span>
      <button type="button" className="ui-icon-button" disabled={busy || checking} title={t("feedback.recheck")} aria-label={t("feedback.recheck")} onClick={recheck}><RefreshCw className={checking ? "animate-spin" : undefined} size={14} /></button>
    </div>
  </div>;
}

export function feedbackRecordLabel(record: FeedbackRecord): string {
  if (record.status === "local" && record.handoff?.state === "sent") {
    const file = record.handoff.fileState;
    return t(file === "sent" ? "feedback.fullSent" : file === "sending" || file === "unconfirmed" ? "feedback.fileUnknown" : file === "failed" ? "feedback.fileFailed" : "feedback.summarySent");
  }
  if (record.status === "local" && record.handoff) return t(record.handoff.state === "unconfirmed" || record.handoff.state === "sending" ? "feedback.summaryUnknown" : "feedback.packageSaved");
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

export function FeedbackDialog({ onClose, source = "settings/app" }: { onClose: () => void; source?: string }) {
  const bridge = window.ogb?.feedback;
  const [page, setPage] = useState<"draft" | "preview" | "history">("draft");
  const [description, setDescription] = useState("");
  const [drafts, setDrafts] = useState<ImageDraft[]>([]);
  const [records, setRecords] = useState<FeedbackRecord[]>([]), [record, setRecord] = useState<FeedbackRecord>();
  const [savedImages, setSavedImages] = useState<Thumbnail[]>([]), [imageError, setImageError] = useState("");
  const [internalDraft, setInternalDraft] = useState(false);
  const [detailed, setDetailed] = useState(false);
  const [network, setDelivery] = useState<FeedbackDelivery>(), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [checking, setChecking] = useState(true), [privacy, setPrivacy] = useState(false);
  const [resumeAfterSave, setResumeAfterSave] = useState<FeedbackRecord>();
  const [dragging, setDragging] = useState(false);
  const [notice, setNotice] = useState(""), [viewer, setViewer] = useState<Thumbnail>(), [closing, setClosing] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<string>();
  const picker = useRef<HTMLInputElement>(null), input = useRef<HTMLTextAreaElement>(null), body = useRef<HTMLDivElement>(null), continueButton = useRef<HTMLButtonElement>(null);
  const gate = useRef(false), alive = useRef(true), draftRef = useRef(drafts), urls = useRef(new Set<string>());
  const previousImage = useRef<string | undefined>(undefined);
  const deliveryVersion = useRef(0);
  const readDelivery = async (action: () => Promise<FeedbackDelivery>, check = false) => {
    const generation = ++deliveryVersion.current;
    if (check) setChecking(true);
    try {
      const next = await action();
      if (alive.current && generation === deliveryVersion.current) setDelivery(next);
    } catch (cause) {
      if (!check) throw cause;
      if (alive.current && generation === deliveryVersion.current) setDelivery(previous => previous && { ...previous, channel: "unavailable", checkedAt: undefined });
    } finally {
      if (alive.current && generation === deliveryVersion.current) setChecking(false);
    }
  };
  const recordId = record?.payload.feedbackId, recordImageCount = record?.attachments?.length ?? 0;
  const confirming = page === "preview" && record?.status === "local" && (!record.handoff || record.handoff.state === "saved");
  const editable = page === "draft";
  const locked = !!(record?.internalOnly || record?.handoff) && confirming;
  const delivery = network && locked ? { ...network, channel: "welink" as const, mode: "intranet" as const } : network;
  const welinkLogin = useWelinkLogin(bridge, delivery?.cliPath, confirming && delivery?.channel === "welink");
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
    void readDelivery(() => bridge.delivery(), true);
    return () => { active = false; deliveryVersion.current++; };
  }, [bridge]);
  const installPhase = delivery?.cliInstall?.phase;
  const installing = ["checking", "downloading", "verifying"].includes(installPhase ?? "");
  const watchNetwork = (editable || confirming) && !checking && (!delivery || delivery.mode === "auto") && !welinkLogin.active && !busy && !installing;
  useEffect(() => {
    if (!bridge || !watchNetwork) return;
    const poll = () => {
      if (!document.hidden && !gate.current) void readDelivery(() => bridge.delivery()).catch(() => {});
    };
    const recheck = () => {
      if (!gate.current) void readDelivery(() => bridge.delivery(true), true);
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
    if (!bridge || !installing || checking) return;
    const timer = setInterval(() => { void readDelivery(() => bridge.delivery()).catch(() => {}); }, 1000);
    return () => clearInterval(timer);
  }, [bridge, installing, checking]);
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
    if (record?.status === "local" && !record.handoff && detailed === !!record.payload.diagnostics.logs && description.trim() === record.payload.description) {
      const previous = record.attachments?.length ? await bridge.images(record.payload.feedbackId) : [];
      if (previous.length === draftRef.current.length && previous.every((image, index) => image.label === draftRef.current[index].name && image.data.length === draftRef.current[index].data.length && image.data.every((value, offset) => value === draftRef.current[index].data[offset]))) {
        releaseDrafts(); setDescription(""); setInternalDraft(false); setPage("preview"); setImageError(""); return;
      }
    }
    const value = await bridge.prepare(description, source, draftRef.current.map(({ name, source, data }) => ({ name, source, data })), { detailed, events: feedbackSnapshot(), internalOnly: internalDraft || network?.channel === "welink" });
    if (!alive.current) return;
    releaseDrafts(); setDescription(""); setInternalDraft(false); setDetailed(false); update(value); setPage("preview"); setImageError("");
  };
  const back = () => void run(async () => {
    if (!bridge || !record) return;
    const files: FeedbackImageContent[] = record.attachments?.length ? await bridge.images(record.payload.feedbackId) : [];
    if (!alive.current) return;
    releaseDrafts();
    keepDrafts(files.map(file => ({ key: randomUuid(), name: file.label, source: "file", data: file.data, url: trackUrl(file.data, file.type) })));
    setInternalDraft(!!record.internalOnly || !!record.handoff); setDetailed(!!record.payload.diagnostics.logs); setDescription(record.payload.description); setPage("draft"); setImageError("");
  });
  const close = () => {
    if (gate.current) return;
    if (viewer) { setViewer(undefined); return; }
    if (closing) { setClosing(false); setResumeAfterSave(undefined); return; }
    if (description.trim() || drafts.length) setClosing(true); else onClose();
  };
  const send = () => void run(async () => {
    if (!bridge || !record || !delivery || checking) return;
    deliveryVersion.current++;
    const current = await bridge.delivery(); setDelivery(current);
    if (!locked && current.channel !== delivery.channel) throw new Error("feedback.networkChanged");
    update(await bridge.send(record.payload.feedbackId, delivery.channel));
  });
  const imageThumbs: Thumbnail[] = editable ? drafts.map(image => ({ name: image.key, label: image.name, bytes: image.data.length, url: image.url })) : savedImages;
  const count = editable ? drafts.length : recordImageCount;
  const viewImage = (image: Thumbnail) => { previousImage.current = image.name; setViewer(image); };
  const missingImages = !editable && recordImageCount > 0 && savedImages.length !== recordImageCount;
  const canSupplement = !!record?.attachments?.length && record.status === "submitted" && (!record.images || record.images.status === "failed");
  const channel = checking ? undefined : delivery?.channel;
  const localOnly = !checking && (!channel || channel === "unavailable");
  const sendDisabled = busy || checking || !localOnly && (missingImages || channel === "welink" && (!delivery?.cliAvailable || welinkLogin.state.phase !== "ready"));
  const imageStatus = record?.images?.status;
  const title = viewer ? t("feedback.imagePreview") : closing ? t("feedback.keepDraftTitle") : page === "history" ? t("feedback.history") : confirming ? t("feedback.confirm") : t("feedback.title");

  const openRecord = (item: FeedbackRecord) => {
    if (item.status === "local" && (description.trim() || drafts.length)) {
      setResumeAfterSave(item); setClosing(true); return;
    }
    setRecord(item); setPage("preview");
  };
  const finishDraft = () => {
    if (!resumeAfterSave) { onClose(); return; }
    releaseDrafts(); setDescription(""); setInternalDraft(false); setClosing(false); setRecord(resumeAfterSave); setPage("preview"); setResumeAfterSave(undefined);
  };
  const showEditor = () => { setPage("draft"); setError(""); setNotice(""); setPendingDelete(undefined); };
  const removeRecord = (id: string) => void run(async () => {
    if (!bridge) return;
    const next = await bridge.delete(id);
    if (!alive.current) return;
    setRecords(next); setPendingDelete(undefined);
    if (record?.payload.feedbackId === id) {
      setRecord(undefined);
      if (page === "preview") setPage("draft");
    }
    setNotice(t("feedback.deleted"));
  });
  const titleAction = !bridge || viewer || closing || confirming ? undefined : page === "history" ?
    <button type="button" className="ui-icon-button feedback-history-back" aria-label={t("feedback.new")} onClick={showEditor}><ChevronLeft size={18} /></button> :
    <div className="feedback-actions">
      {!editable && <button type="button" disabled={busy} onClick={showEditor}>{t("feedback.new")}</button>}
      <button type="button" disabled={busy} onClick={() => { setPage("history"); setError(""); setNotice(""); setPendingDelete(undefined); }}><History size={16} />{t("feedback.history")}</button>
    </div>;

  const thumbnails = <div className="feedback-thumbnails">{imageThumbs.map(image => <figure key={image.name}>
    <button type="button" className="feedback-thumbnail" data-image-name={image.name} title={`${image.label} · ${(image.bytes / 1024).toFixed(0)} KB`} aria-label={`${t("feedback.imagePreview")} ${image.label}`} onClick={() => viewImage(image)}>
      <img src={image.url} alt={image.label} />
    </button>
    {editable && <button type="button" className="feedback-remove" disabled={busy} aria-label={t("feedback.imageRemove", { name: image.label })} onClick={() => {
      URL.revokeObjectURL(image.url); urls.current.delete(image.url);
      keepDrafts(draftRef.current.filter(item => item.key !== image.name));
      setImageError("");
    }}><X size={12} /></button>}
  </figure>)}</div>;
  const editor = <div className="feedback-editor" data-dragging={dragging || undefined}
    onDragOver={event => { if (event.dataTransfer.types.includes("Files")) { event.preventDefault(); setDragging(true); } }}
    onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false); }}
    onDrop={event => {
      setDragging(false);
      if (!event.dataTransfer.files.length) return;
      event.preventDefault();
      if (!busy) addFiles([...event.dataTransfer.files], "file");
    }}>
    <textarea ref={input} id="feedback-description" aria-label={t("feedback.description")} value={description} disabled={busy} maxLength={4000} placeholder={t("feedback.placeholder")} onChange={event => setDescription(event.target.value)} />
    {count > 0 && thumbnails}
    <div className="feedback-toolbar">
      <button type="button" className="feedback-add" title={t("feedback.imageFormats")} disabled={busy || count >= feedbackImageLimit} onClick={() => picker.current?.click()}>
        <ImagePlus size={16} />{t("feedback.addImages")}{count > 0 && ` ${count}/${feedbackImageLimit}`}
      </button>
      {!count && <span className="feedback-paste">{t("feedback.pasteHint")}</span>}
      <span className="feedback-counter">{description.length} / 4000</span>
      <input ref={picker} type="file" hidden multiple accept="image/png,image/jpeg,image/webp,image/gif" onChange={event => { const files = [...event.target.files ?? []]; event.target.value = ""; if (files.length) addFiles(files, "file"); }} />
    </div>
  </div>;

  const toolNeedsAttention = !!delivery && (!delivery.cliAvailable || delivery.cliSelectedPath !== undefined && delivery.cliSelectedPath !== delivery.cliPath || delivery.cliInstall?.phase === "error");
  const tool = bridge && delivery && <details className="feedback-tool-details" open={toolNeedsAttention}><summary tabIndex={0}>{t("welinkCli.toolDetails")}</summary><WelinkCliControls path={delivery.cliPath} selectedPath={delivery.cliSelectedPath} busy={busy || welinkLogin.active} choose={() => void run(() => readDelivery(() => bridge.chooseCli()))} reset={() => void run(() => readDelivery(() => bridge.resetCli()))} install={() => void run(() => readDelivery(() => bridge.installCli()))} installation={delivery.cliInstall} /></details>;
  const needsLogin = channel === "welink" && delivery?.cliAvailable && welinkLogin.state.phase === "required";
  const footer = !bridge ? undefined : viewer ? <button type="button" className="ui-button" onClick={() => setViewer(undefined)}>{t("feedback.backToFeedback")}</button> : closing ? <>
    <button ref={continueButton} type="button" className="ui-button" onClick={() => { setClosing(false); setResumeAfterSave(undefined); setPage("draft"); }}>{t("feedback.keepEditing")}</button>
    <button type="button" className="ui-button" onClick={finishDraft}>{t("feedback.discard")}</button>
    <button type="button" className="ui-button feedback-primary" disabled={busy || !description.trim()} onClick={() => void run(async () => { await prepare(); finishDraft(); })}>{t("feedback.keepDraft")}</button>
  </> : page === "history" ? records.some(item => Date.parse(item.createdAt) < Date.now() - 30 * 86400000) &&
    <button type="button" className="ui-button" disabled={busy} onClick={() => {
      if (window.confirm(t("feedback.clearConfirm"))) void run(async () => {
        const remaining = await bridge.clearExpired();
        setRecords(remaining);
        if (!remaining.some(item => item.payload.feedbackId === recordId)) setRecord(undefined);
      });
    }}>{t("feedback.clearExpired")}</button> : editable ? <div className="feedback-footer-row">
    <button type="button" className="feedback-privacy" aria-expanded={privacy} aria-controls="feedback-privacy" onClick={() => setPrivacy(value => !value)}>
      <ShieldCheck size={15} />{t("feedback.privacyShort")}<ChevronDown size={14} />
    </button>
    <button type="button" className="ui-button feedback-primary" disabled={busy || !description.trim()} onClick={() => void run(prepare)}>{t("feedback.preview")}<ArrowRight size={15} /></button>
  </div> : confirming ? <div className="feedback-footer-row">
    <button type="button" className="ui-button feedback-back" disabled={busy} onClick={back}><ArrowLeft size={15} />{t("feedback.back")}</button>
    {needsLogin ? <button type="button" className="ui-button feedback-primary" disabled={busy || installing} onClick={() => void run(() => welinkLogin.action(() => bridge.login(false)))}>
      <QrCode size={16} />{t("welinkLogin.start")}
    </button> : <button type="button" className="ui-button feedback-primary" disabled={sendDisabled} onClick={localOnly ? close : send}>
      {busy ? <RefreshCw className="animate-spin" size={15} /> : localOnly ? <Save size={15} /> : <Send size={15} />}
      {t(localOnly ? "feedback.keepDraft" : channel === "welink" ? "feedback.sendSummary" : "feedback.send")}
    </button>}
  </div> : <div className="feedback-footer-row"><button type="button" className="ui-button feedback-back" disabled={busy} onClick={() => void run(async () => { if (record && await bridge.export(record.payload.feedbackId)) setNotice(t("feedback.exported")); })}><Download size={14} />{t("feedback.export")}</button>
    {record?.status === "local" && record.handoff ? <button type="button" className="ui-button feedback-primary" onClick={close}>{t("feedback.done")}</button> :
    <button type="button" className="ui-button feedback-primary" disabled={busy} onClick={() => void run(async () => { if (record) update(await (canSupplement || record.status === "pending" && record.error ? bridge.send(record.payload.feedbackId, "online") : bridge.refresh(record.payload.feedbackId))); })}><RefreshCw size={14} />{t(canSupplement ? "feedback.retryImages" : record?.status === "pending" && record.error ? "feedback.retry" : "feedback.refresh")}</button>}
  </div>;

  return <SettingsDialog title={title} titleAction={titleAction} onClose={close} busy={busy} footer={footer}>
    <div className="feedback-panel" data-editing={editable && !closing && !viewer || undefined} data-preview={confirming || undefined} ref={body} tabIndex={-1} onPasteCapture={paste}>
      {!bridge ? <p className="feedback-muted">{t("feedback.desktopOnly")}</p> : viewer ? <FeedbackImageViewer {...viewer} apply={editable ? data => {
        if (!alive.current || previousImage.current !== viewer.name) return;
        keepDrafts(draftRef.current.map(item => item.key !== viewer.name ? item : {
          ...item, data, name: item.name.replace(/\.[^.]+$/, "") + ".png", url: trackUrl(data, "image/png")
        }));
        URL.revokeObjectURL(viewer.url); urls.current.delete(viewer.url);
        setViewer(undefined);
      } : undefined} /> : closing ? <p className="feedback-muted">{t("feedback.draftNotice")}</p> : <>
        {page === "history" ? <div className="feedback-history">{records.length ? records.map(item => {
          const id = item.payload.feedbackId, confirmingDelete = pendingDelete === id;
          return <div className="feedback-history-row" key={id}>
            <button type="button" className="feedback-history-select" disabled={busy} onClick={() => openRecord(item)}>
              <span>{item.payload.description}</span>
              <small>{feedbackRecordLabel(item)} · {new Date(item.createdAt).toLocaleString(document.documentElement.lang, { dateStyle: "short", timeStyle: "short" })}{!!item.attachments?.length && ` · ${t("feedback.imageCount", { count: item.attachments.length })}`}</small>
              <ChevronRight size={16} />
            </button>
            {confirmingDelete ? <div className="feedback-history-confirm" role="group" aria-label={t("feedback.confirmDelete")}>
              <p className="feedback-hint">{t("feedback.deleteHint")}</p>
              <div className="feedback-history-confirm-actions">
                <button type="button" disabled={busy} onClick={() => removeRecord(id)}>{t("feedback.confirmDelete")}</button>
                <button type="button" autoFocus disabled={busy} onClick={() => setPendingDelete(undefined)}>{t("common.cancel")}</button>
              </div>
            </div> : <button type="button" className="feedback-history-delete" disabled={busy} aria-label={t("feedback.deleteHistory", { name: item.payload.description })} onClick={() => { setPendingDelete(id); setError(""); setNotice(""); }}>{t("common.delete")}</button>}
          </div>;
        }) : <p className="feedback-muted">{t("feedback.emptyHistory")}</p>}</div> : <>
          {editable ? editor : record && <>
            {!confirming && <p className="feedback-record-state" role="status">{feedbackRecordLabel(record)}</p>}
            <section className="feedback-problem">
              <p>{record.payload.description}</p>
              {count > 0 && thumbnails}
              {confirming && <div className="feedback-reminder"><ShieldCheck size={15} />{t(count ? "feedback.imagePrivacy" : "feedback.review")}</div>}
            </section>
          </>}
          {(imageError || missingImages) && <p role="alert" className="feedback-error">{imageError || t("feedback.imageLoad")}</p>}
          {editable && <div hidden={!privacy} id="feedback-privacy" className="feedback-hint">
            <p>{t("feedback.privacy")}</p>
            <label className="feedback-log-option"><input type="checkbox" checked={detailed} disabled={busy} onChange={event => setDetailed(event.target.checked)} />{t("feedback.includeLogs")}</label>
          </div>}
          {confirming && <div className="feedback-meta">
            <FeedbackRoute delivery={delivery} checking={checking} busy={busy} locked={locked || delivery?.company}
              change={mode => void run(() => readDelivery(() => bridge.setMode(mode), true))}
              recheck={() => void run(() => readDelivery(() => bridge.delivery(true), true))} />
            {localOnly && <p className="feedback-hint">{t("feedback.routeUnavailable")}</p>}
            {channel === "welink" && delivery && <>
              <p className="feedback-hint">{t(count ? "feedback.handoffImages" : "feedback.handoffText", { receiver: delivery.receiver })}</p>
              {toolNeedsAttention && tool}
              {needsLogin && <p className="feedback-hint">{t("welinkLogin.help")}</p>}
              {delivery.cliAvailable && !needsLogin && welinkLogin.state.phase !== "ready" && <WelinkLoginPanel state={welinkLogin.state} busy={busy} installing={installing} login={restart => void run(() => welinkLogin.action(() => bridge.login(restart)))} check={() => void run(() => welinkLogin.action(() => bridge.checkLogin()))} cancel={() => void welinkLogin.action(() => bridge.cancelLogin()).catch(() => setError(t("feedback.failed")))} browser={() => void run(() => bridge.openLoginUrl())} terminal={() => void run(() => welinkLogin.action(() => bridge.openLoginTerminal()))} />}
            </>}
          </div>}
          {!editable && record && <>{record.attachments?.length && !confirming && !record.handoff ? <div className="feedback-delivery"><span>{t("feedback.images")}</span><span role="status">{t(imageStatus === "submitted" ? "feedback.imagesUploaded" : imageStatus === "pending" ? "feedback.imagesForwarding" : imageStatus === "failed" ? "feedback.imagesFailed" : imageStatus === "expired" ? "feedback.imagesExpired" : "feedback.imagesUnknown")}</span>{record.images && <p className="feedback-hint">{t("feedback.imagesUntil", { date: new Date(record.images.expiresAt).toLocaleDateString(document.documentElement.lang) })}</p>}</div> : null}
            {record.payload.diagnostics.logs && <p className="feedback-hint">{t("feedback.logsIncluded")}</p>}
            {record.handoff?.state === "sent" && record.handoff.fileState !== "sent" && <p className="feedback-hint">{t("feedback.manualFile", { receiver: record.handoff.receiver })}</p>}
            <details className="feedback-details"><summary><ChevronRight size={13} />{t("feedback.details")}</summary>
              {confirming && channel === "welink" && <>
                {!toolNeedsAttention && tool}
                {needsLogin && <button type="button" className="ui-button ui-button-sm" disabled={busy || installing} onClick={() => void run(() => welinkLogin.action(() => bridge.openLoginTerminal()))}>{t("welinkLogin.terminal")}</button>}
                {(needsLogin || welinkLogin.state.phase === "ready") && <button type="button" className="ui-button ui-button-sm" disabled={busy} onClick={() => void run(() => welinkLogin.action(() => bridge.checkLogin()))}>{t("welinkLogin.check")}</button>}
                <details className="feedback-handoff"><summary tabIndex={0}>{t("feedback.manualOptions")}</summary><button type="button" className="ui-button" disabled={busy || !record} onClick={() => void run(async () => { if (!record) return; const result = await bridge.copyWelink(record.payload.feedbackId); update(result.record); setNotice(t(result.opened ? "feedback.manualOpened" : "feedback.manualCopied")); })}><Clipboard size={13} />{t("feedback.manual")}</button></details>
              </>}
              <p className="feedback-id">{record.payload.feedbackId}</p><pre>{JSON.stringify(record.payload, null, 2)}</pre><div className="feedback-detail-actions"><button type="button" className="ui-button" disabled={busy} onClick={() => void run(async () => { await bridge.copy(record.payload.feedbackId); setNotice(t("feedback.copied")); })}><Clipboard size={13} />{t("feedback.copy")}</button><button type="button" className="ui-button" disabled={busy} onClick={() => void run(async () => { if (await bridge.export(record.payload.feedbackId)) setNotice(t("feedback.exported")); })}><Download size={13} />{t("feedback.export")}</button>
                <button type="button" className="ui-button" disabled={busy} onClick={() => {
                  if (!window.confirm(t("feedback.removeConfirm"))) return;
                  void run(async () => {
                    await bridge.remove(record.payload.feedbackId);
                    setRecords(items => items.filter(item => item.payload.feedbackId !== record.payload.feedbackId));
                    setRecord(undefined); setPage("history");
                  });
                }}>{t("feedback.removeLocal")}</button>
              </div>{record.handoff?.packagePath && <p className="feedback-hint">{record.handoff.packagePath}</p>}</details>
            {record.error && <p role="alert" className="feedback-error">{t(record.error === "feedback.imageServerLimit" || record.error === "feedback.imageStorageFull" ? record.error : "feedback.receiptError")}</p>}{record.handoff?.error && <p role="alert" className="feedback-error">{t("feedback.handoffError")}</p>}
          </>}
        </>}
        {error && <p role="alert" className="feedback-error">{error}</p>}{notice && <p role="status" className="feedback-hint"><Check size={13} />{notice}</p>}
      </>}
    </div>
  </SettingsDialog>;
}
