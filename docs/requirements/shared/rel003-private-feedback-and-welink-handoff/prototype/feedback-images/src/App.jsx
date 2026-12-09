import { useEffect, useRef, useState } from "react";
import { ArrowDownToLine, ArrowLeft, ArrowRight, CheckCircle2, ChevronDown, ChevronRight, CircleAlert, Clipboard, Clock3, FileJson, History, ImagePlus, LoaderCircle, Maximize2, Moon, Plus, RefreshCw, Send, ShieldCheck, Smartphone, Sun, X } from "lucide-react";

const sample = { key: "sample", name: "设置页截图.png", bytes: 82142, type: "image/png", url: "/samples/settings.png" };
const example = "在「设置 → 关于」里点击「发送反馈」，找不到添加截图的入口。\n期望能把问题截图和描述一起提交，方便说明遇到的问题。";
const sampleId = "da7b21c4-7b04-48ac-9f12-6a38f294b650";
const scenes = [
  ["empty", "开始反馈", "空白表单"], ["attached", "添加图片", "选择、粘贴与移除"],
  ["preview", "核对并发送", "冻结描述与附件"], ["received", "发送完成", "文字与图片均已收到"],
  ["partial", "图片待补传", "文字已收到，图片待确认"], ["failed", "送达未确认", "保留原编号重试"],
  ["intranet", "内网转交", "摘要与完整反馈包"], ["offline", "暂时离线", "先保存在本机"],
  ["history", "反馈记录", "查看进展与本机附件"], ["expired", "图片已到期", "本机附件继续保留"],
];
const params = new URLSearchParams(window.location.search);
const initialScene = scenes.some(item => item[0] === params.get("scene")) ? params.get("scene") : "attached";
function size(bytes) { return bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`; }
function Button({ children, primary = false, quiet = false, ...props }) {
  return <button type="button" className={`button ${primary ? "primary" : quiet ? "quiet" : "secondary"}`} {...props}>{children}</button>;
}

export function App() {
  const [scene, setScene] = useState(initialScene);
  const [theme, setTheme] = useState(params.get("theme") === "midnight" ? "midnight" : "daylight");
  const [narrow, setNarrow] = useState(false);
  const [tab, setTab] = useState("new");
  const [phase, setPhase] = useState("draft");
  const [description, setDescription] = useState("");
  const [images, setImages] = useState([]);
  const [id, setId] = useState(sampleId);
  const [route, setRoute] = useState("auto");
  const [network, setNetwork] = useState("online");
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [viewer, setViewer] = useState(null);
  const [closed, setClosed] = useState(false);
  const [closeConfirm, setCloseConfirm] = useState(false);
  const [editing, setEditing] = useState(false);
  const [openedHistory, setOpenedHistory] = useState(false);
  const [record, setRecord] = useState({ description: example, images: [sample], phase: "received", id: sampleId });
  const picker = useRef(null), dialog = useRef(null), heading = useRef(null), input = useRef(null), opener = useRef(null);
  const previousFocus = useRef(null), urls = useRef([]), timers = useRef([]);
  const busy = phase === "sending";
  const channel = route === "intranet" ? "welink" : network === "offline" ? "offline" : "online";
  const frozen = phase !== "draft";
  const confirming = phase === "preview" && tab === "new";
  function later(fn, ms = 900) { timers.current.push(window.setTimeout(fn, ms)); }
  function saveRecord(nextPhase) { setRecord({ description, images: [...images], phase: nextPhase, id }); }

  function loadScene(value) {
    timers.current.forEach(clearTimeout); timers.current = [];
    setScene(value); setDescription(value === "empty" ? "" : example); setImages(value === "empty" ? [] : [sample]); setId(value === "empty" ? crypto.randomUUID() : sampleId);
    setRoute(value === "intranet" ? "intranet" : "auto"); setNetwork(value === "offline" ? "offline" : "online");
    setPhase(["preview", "intranet"].includes(value) ? "preview" : ["received", "partial", "failed", "expired"].includes(value) ? value : "draft");
    setTab(value === "history" ? "history" : "new"); setError(""); setNotice(""); setViewer(null); setClosed(false); setCloseConfirm(false);
    setEditing(false); setOpenedHistory(false); setChecking(false);
  }
  useEffect(() => { loadScene(initialScene); return () => { timers.current.forEach(clearTimeout); urls.current.forEach(URL.revokeObjectURL); }; }, []);
  useEffect(() => { document.documentElement.dataset.skin = theme; }, [theme]);
  useEffect(() => {
    if (closed) { opener.current?.focus(); return; }
    if (viewer || closeConfirm) return;
    if (previousFocus.current?.isConnected) { previousFocus.current.focus(); previousFocus.current = null; return; }
    if (phase === "draft" && tab === "new") input.current?.focus(); else heading.current?.focus();
  }, [phase, tab, closed, scene, viewer, closeConfirm]);
  useEffect(() => { if (notice) { const timer = setTimeout(() => setNotice(""), 5000); return () => clearTimeout(timer); } }, [notice]);
  function requestClose() {
    if (phase === "draft" && (description.trim() || images.length)) setCloseConfirm(true); else setClosed(true);
  }
  useEffect(() => {
    function onKey(event) {
      if (event.isComposing || event.defaultPrevented || closed) return;
      if (event.key === "Escape") {
        if (event.target instanceof Element && event.target.closest("select")?.matches(":open")) return;
        event.preventDefault();
        if (viewer) { setViewer(null); previousFocus.current?.focus(); }
        else if (closeConfirm) setCloseConfirm(false);
        else if (!busy) requestClose();
      }
      if (event.key === "Tab") {
        const scope = dialog.current?.querySelector("[data-subdialog]") || dialog.current;
        const controls = [...(scope?.querySelectorAll('button:not([disabled]),textarea,select,input:not([type="file"]),summary,[tabindex="0"]') || [])].filter(node => node.getClientRects().length);
        const at = controls.indexOf(document.activeElement);
        if (controls.length && (at < 0 || event.shiftKey && at === 0 || !event.shiftKey && at === controls.length - 1)) {
          event.preventDefault(); controls[event.shiftKey ? controls.length - 1 : 0].focus();
        }
      }
    }
    window.addEventListener("keydown", onKey); return () => window.removeEventListener("keydown", onKey);
  });

  function addFiles(files) {
    if (frozen || busy) return;
    const next = [...images], errors = [];
    for (const file of files) {
      if (next.length >= 5) { errors.push(`最多添加 5 张图片，「${file.name}」未添加。`); continue; }
      if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type) || !file.size) { errors.push(`「${file.name}」格式不支持，请选择 PNG、JPEG、WebP 或 GIF。`); continue; }
      if (file.size > 5 * 1024 * 1024) { errors.push(`「${file.name}」超过 5 MB，未添加。`); continue; }
      const url = URL.createObjectURL(file); urls.current.push(url);
      next.push({ key: crypto.randomUUID(), name: file.name, bytes: file.size, type: file.type, url, file });
    }
    setImages(next); setError(errors.join(" "));
  }
  function prepare() {
    if (!description.trim()) { setError("请先填写问题描述。"); input.current?.focus(); return; }
    const nextId = editing ? crypto.randomUUID() : id;
    setId(nextId); setRecord({ description, images: [...images], phase: "preview", id: nextId }); setPhase("preview"); setError(""); setEditing(false);
  }
  function send() {
    setPhase("sending");
    later(() => { const nextPhase = channel === "welink" ? "handoff" : "received"; setPhase(nextPhase); saveRecord(nextPhase); });
  }
  function retry() { setPhase("sending"); later(() => { setPhase("received"); saveRecord("received"); setNotice("已更新原反馈，反馈编号保持不变。"); }); }
  function downloadPackage() { setNotice(images.length ? "演示：保存 ZIP 反馈包，内含描述、诊断和图片。保存不会发送反馈。" : "演示：保存反馈 JSON。保存不会发送反馈。"); }
  async function copySummary() {
    try { await navigator.clipboard.writeText(`AI Bot 问题反馈\n编号：${id}\n${description}\n图片 ${images.length} 张，完整反馈包需另行转交。`); setNotice("摘要已复制，请在 WeLink 粘贴，并另外转交完整反馈包。"); }
    catch { setNotice("浏览器未允许复制；正式应用使用本机剪贴板。"); }
  }
  function showImage(image, event) { previousFocus.current = event.currentTarget; setViewer(image); }
  function openHistory() { setDescription(record.description); setImages(record.images); setId(record.id); setPhase(record.phase); setTab("new"); setOpenedHistory(true); }
  const title = busy ? "正在发送反馈" : phase === "partial" ? "图片尚未确认送达" : phase === "failed" ? "暂时无法确认送达" : phase === "handoff" ? "摘要已发送" : phase === "expired" ? "服务器图片已到期" : "反馈已提交";

  function attachments() {
    return <section className="attachment-section" aria-label="图片附件">
      <div className="section-label"><span>{confirming ? "图片" : "图片附件"} {!confirming && <span className="muted">{frozen ? `${images.length} 张` : "（可选）"}</span>}</span>{confirming ? <span className="counter">{images.length} 张</span> : !frozen && <span className="counter">{images.length} / 5</span>}</div>
      {images.length ? <div className="thumbnails">{images.map(image => <figure key={image.key}>
        <button className="thumb-image" type="button" aria-label={`查看图片 ${image.name}`} title={`${image.name} · ${size(image.bytes)}`} onClick={event => showImage(image, event)}><img src={image.url} alt={image.name} /><span className="image-zoom"><Maximize2 size={14} /></span></button>
        {!frozen && <button type="button" className="remove-image" aria-label={`移除图片 ${image.name}`} onClick={() => setImages(items => items.filter(item => item.key !== image.key))}><X size={12} /></button>}
        <figcaption title={image.name}>{image.name}</figcaption>{!confirming && <span className="file-size">{size(image.bytes)}</span>}
      </figure>)}{!frozen && images.length < 5 && <button className="add-tile" type="button" onClick={() => picker.current?.click()}><Plus size={20} /><span>添加图片</span></button>}</div>
        : !frozen && <button type="button" className="upload-empty" onClick={() => picker.current?.click()}><ImagePlus size={20} /><span><strong>添加图片</strong><span className="upload-paste">，或直接粘贴截图</span></span></button>}
      {!frozen && <p className="hint">PNG、JPEG、WebP、GIF · 每张最多 5 MB</p>}
      {!!images.length && <p className="hint image-privacy">{confirming ? "请检查图片中的敏感信息。" : channel === "welink" ? "图片随完整反馈包转交，WeLink 摘要不含图片。" : "仅附带你添加的图片，发送前请遮盖其中的敏感信息。"}</p>}
      {error && <p className="inline-error" role="alert"><CircleAlert size={14} />{error}</p>}
      <input ref={picker} type="file" hidden accept="image/png,image/jpeg,image/webp,image/gif" multiple onChange={event => { addFiles([...event.target.files || []]); event.target.value = ""; }} />
    </section>;
  }
  function routes(compact = false) {
    return <section className={`route-section ${compact ? "route-compact" : ""}`}><div className="route-controls"><label htmlFor="route">{compact ? "发送方式" : "传输方式"}</label><div className="select-wrap"><select id="route" value={route} disabled={busy} onChange={event => setRoute(event.target.value)}><option value="auto">自动判断</option><option value="online">在线提交</option><option value="intranet">内网转交</option></select><ChevronDown size={14} /></div>{compact && <span className="route-mini-status" role="status"><span className={`status-dot ${checking || channel === "offline" ? "unknown" : ""}`} />{checking ? "检测中" : channel === "welink" ? "内网" : channel === "offline" ? "离线" : "在线"}</span>}<Button quiet aria-label="重新检测反馈通道" title="重新检测" disabled={checking || busy} onClick={() => { setChecking(true); later(() => { setChecking(false); setNotice("检测完成，当前反馈通道未变化。"); }, 700); }}><RefreshCw size={14} className={checking ? "spin" : ""} />{!compact && (checking ? "检测中" : "重新检测")}</Button></div>
      {!compact && <p className="route-status" role="status"><span className={`status-dot ${checking || channel === "offline" ? "unknown" : ""}`} />{checking ? "正在检测反馈通道…" : channel === "welink" ? "通过 WeLink 发送摘要，完整反馈包另行转交。" : channel === "offline" ? "暂时无法连接。可先保存在本机，稍后再发送。" : "公网接收服务可达，可通过 HTTPS 提交。"}</p>}</section>;
  }

  return <div className="design-workspace">
    <aside className="design-rail"><div className="design-brand">AI Bot <span>/ 反馈</span></div><h1>让问题说清楚。</h1><p className="design-intro">描述、截图和诊断，<br />在同一条反馈里。</p><div className="design-nav-label">查看交互状态</div>
      <nav aria-label="原型场景">{scenes.map(([value, name, subtitle]) => <button type="button" key={value} className={scene === value ? "selected" : ""} onClick={() => loadScene(value)}><span className="nav-marker">{scene === value ? <ArrowRight size={14} /> : <span />}</span><span>{name}<small>{subtitle}</small></span></button>)}</nav>
      <div className="rail-note"><ShieldCheck size={15} /><span>仅 AI Bot 设计原型<br />所有发送与回执均为演示</span></div></aside>
    <main className="preview-workspace"><header className="preview-toolbar"><div><span className="prototype-mark" />交互高保真 <span className="toolbar-divider">/</span><span className="toolbar-scene">{scenes.find(item => item[0] === scene)?.[1]}</span></div><div className="toolbar-actions"><button type="button" className={narrow ? "active" : ""} aria-label={narrow ? "切换桌面预览" : "切换窄窗口预览"} onClick={() => setNarrow(!narrow)}><Smartphone size={15} /><span>{narrow ? "桌面" : "窄窗"}</span></button><button type="button" aria-label={theme === "daylight" ? "切换深色主题" : "切换浅色主题"} onClick={() => setTheme(theme === "daylight" ? "midnight" : "daylight")}>{theme === "daylight" ? <Moon size={15} /> : <Sun size={15} />}</button></div></header>
      <div className={`stage ${narrow ? "narrow" : ""}`}><div className="app-backdrop" aria-hidden="true" />{closed ? <div className="reopen"><p>反馈窗口已关闭</p><Button primary ref={opener} onClick={() => setClosed(false)}>重新打开反馈</Button></div> : <div className="scrim">
        <section className={`feedback-dialog ${confirming ? "preview-dialog" : ""}`} ref={dialog} role="dialog" aria-modal="true" aria-labelledby="feedback-title" aria-busy={busy || undefined} onPasteCapture={event => { const files = [...event.clipboardData.files].filter(file => file.type.startsWith("image/")); if (files.length && !frozen && tab === "new") { event.preventDefault(); addFiles(files); } }}>
          <header className="dialog-header"><h2 id="feedback-title" ref={heading} tabIndex={-1}>{tab === "history" ? "反馈记录" : confirming ? "确认反馈" : "发送反馈"}</h2><button type="button" className="icon-button" aria-label="关闭反馈" disabled={busy} onClick={requestClose}><X size={17} /></button></header>
          {!confirming && <div className="tabs" role="tablist" aria-label="反馈页面"><button type="button" role="tab" disabled={busy} aria-selected={tab === "new"} onClick={() => setTab("new")}>新反馈</button><button type="button" role="tab" disabled={busy} aria-selected={tab === "history"} onClick={() => setTab("history")}><History size={13} />反馈记录</button></div>}
          <div className="dialog-scroll">{tab === "history" ? <div className="history-content"><p className="support-copy">查看本机保存的反馈和处理进展。</p><button type="button" className="history-item" onClick={openHistory}><span><strong>{record.description.split("\n")[0]}</strong><small>今天 16:24 · 图片 {record.images.length} 张</small><span className="history-state"><span className="status-dot" />{record.phase === "preview" || record.phase === "draft" ? "仅保存在本机" : record.phase === "handoff" ? "摘要已发送，反馈包待转交" : "已提交，待处理"}</span></span><ChevronRight size={16} /></button><p className="hint history-hint">复制或保存反馈包不会再次发送反馈。</p></div> : phase === "draft" ? <>
            <p className="support-copy">反馈仅供 AI Bot 维护人员查看。不会自动收集聊天、文件、音频或屏幕。</p><section><div className="section-label"><label htmlFor="description">遇到了什么问题？</label><span className="counter">{description.length} / 4000</span></div><textarea ref={input} id="description" maxLength={4000} rows={4} value={description} placeholder="请说明操作步骤、实际结果和期望结果。" onChange={event => setDescription(event.target.value)} /></section>{attachments()}{routes()}{editing && <p className="hint">更改后会保存为新的反馈，原反馈编号与内容保持不变。</p>}
          </> : <>{openedHistory && <button type="button" className="back-link" onClick={() => { setTab("history"); setPhase("draft"); setOpenedHistory(false); }}><ArrowLeft size={13} />返回反馈记录</button>}
            {phase !== "preview" && <div className={`state-heading ${phase === "failed" || phase === "partial" ? "state-warning" : ""}`}>{busy ? <LoaderCircle size={21} className="spin" /> : phase === "failed" || phase === "partial" ? <CircleAlert size={21} /> : phase === "expired" ? <Clock3 size={21} /> : <CheckCircle2 size={21} />}<div><h3>{title}</h3><p>{busy ? "请稍候，正在提交描述、诊断和所选图片。" : phase === "partial" ? "描述和诊断已收到，图片尚未确认。请保留本机反馈包。" : phase === "failed" ? "反馈已保留在本机，请查询原编号后重试。" : phase === "handoff" ? "完整反馈包尚未转交，请继续发送给维护人。" : phase === "expired" ? "服务器原图已清理，本机图片和反馈包仍可使用。" : "已进入 AI Bot 私有反馈队列，等待维护人员处理。"}</p></div></div>}
            <section className="frozen-description"><div className="section-label">问题描述</div><p>{description}</p></section>{!!images.length && attachments()}
            <div className={phase === "preview" ? "preview-meta" : "delivery-meta"}>
              {phase === "preview" ? routes(true) : <div className="delivery-lines"><div><span>描述与诊断</span><span>{phase === "failed" ? "送达未确认" : busy ? "发送中" : phase === "handoff" ? "完整包待转交" : "已接收"}</span></div>{!!images.length && <div><span>图片附件 · {images.length} 张</span><span className={phase === "partial" ? "warning" : ""}>{phase === "partial" ? "待确认，可补传" : phase === "expired" ? "服务器已到期" : phase === "failed" ? "送达未确认" : busy ? "发送中" : phase === "handoff" ? "随完整包转交" : "已上传并转交"}</span></div>}{phase === "received" && !!images.length && <p className="hint">服务器图片保留至 2027 年 1 月 7 日，到期自动清理。</p>}</div>}
              {channel === "welink" && phase === "preview" && <div className="handoff-callout"><FileJson size={17} /><p>{images.length ? "图片将存入 ZIP 反馈包，请另行转交。" : "诊断将存入反馈包，请另行转交。"}</p></div>}
              <details className="diagnostics"><summary><ChevronRight size={13} />反馈详情</summary><div className="record-id">编号 <span title={id}>{id}</span></div><pre>{JSON.stringify({ product: "ai_bot", appVersion: "0.2.3-rc.6", diagnostics: { platform: "win32", page: "settings/app", events: [{ stage: "application-start", status: "ready" }, { stage: "feedback", status: "preview" }] } }, null, 2)}</pre></details>
            </div>
          </>}</div>
          {tab === "history" ? <footer className="dialog-footer"><span className="footer-caption">记录保存在这台设备上</span><Button primary onClick={() => loadScene("empty")}><Plus size={14} />新建反馈</Button></footer> : phase === "draft" ? <footer className="dialog-footer"><span className="footer-caption"><ShieldCheck size={13} />先预览，再发送</span><Button primary disabled={!description.trim()} onClick={prepare}>保存并预览<ArrowRight size={14} /></Button></footer> : <footer className="dialog-footer frozen-footer"><div className="footer-utilities">{phase !== "preview" && !busy && <Button quiet aria-label="保存反馈包" onClick={downloadPackage}><ArrowDownToLine size={14} /><span>保存反馈包</span></Button>}{phase === "preview" && <Button quiet onClick={() => { setPhase("draft"); setEditing(true); }}>返回修改</Button>}</div><div className="footer-main-actions">
            {phase === "preview" && (channel === "offline" ? <Button primary onClick={() => { saveRecord("preview"); setClosed(true); }}>保存在本机</Button> : <Button primary onClick={send}><Send size={14} />{channel === "welink" ? "发送摘要" : "发送反馈"}</Button>)}{busy && <Button primary disabled><LoaderCircle size={14} className="spin" />正在发送</Button>}{phase === "partial" && <Button primary onClick={retry}><RefreshCw size={14} />查询并补传图片</Button>}{phase === "failed" && <Button primary onClick={retry}><RefreshCw size={14} />查询后重试</Button>}{phase === "handoff" && <Button primary onClick={copySummary}><Clipboard size={14} />复制转交说明</Button>}{(phase === "received" || phase === "expired") && <Button primary onClick={() => setClosed(true)}>完成</Button>}
          </div></footer>}
          {notice && <div className="toast" role="status"><CheckCircle2 size={15} />{notice}</div>}
          {viewer && <div className="subdialog-scrim"><section className="image-viewer" data-subdialog role="dialog" aria-modal="true" aria-label="查看附件图片"><header><span>{viewer.name}</span><button autoFocus type="button" className="icon-button" aria-label="关闭图片预览" onClick={() => { setViewer(null); previousFocus.current?.focus(); }}><X size={17} /></button></header><img src={viewer.url} alt={viewer.name} /><p className="hint">{size(viewer.bytes)} · 发送前请检查图片中的敏感信息</p></section></div>}
          {closeConfirm && <div className="subdialog-scrim"><section className="close-confirm" data-subdialog role="alertdialog" aria-modal="true" aria-labelledby="close-title"><h3 id="close-title">保留这份反馈？</h3><p>描述和图片尚未保存，可继续编辑或先保存在本机。</p><div><Button autoFocus onClick={() => setCloseConfirm(false)}>继续编辑</Button><Button quiet onClick={() => { setDescription(""); setImages([]); setCloseConfirm(false); setClosed(true); }}>放弃</Button><Button primary onClick={() => { saveRecord("draft"); setCloseConfirm(false); setClosed(true); }}>保存在本机</Button></div></section></div>}
        </section></div>}
      </div><footer className="prototype-footer"><span>REL003 · 图片反馈方案</span><span>浏览器内演示，不连接反馈服务、不发送消息</span></footer>
    </main>
  </div>;
}
