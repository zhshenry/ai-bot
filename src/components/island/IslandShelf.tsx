import { useEffect, useId, useRef, useState } from "react";
import { t, intlLocale } from "@/lib/i18n";
import { copyText } from "@/lib/copy-text";
import type { IslandFile, IslandDraft as Draft, IslandNote, IslandState } from "../../../shared/desktop-island.mjs";
import { IconButton, IslandMenu, IslandIcon } from "./IslandControls";

const ISLAND_NOTE_MAX_LENGTH = 20_000;
const emptyDraft = (): Draft => ({ text: '', noteId: null });
const isApplication = (file: IslandFile) => !file.directory && /\.(exe|lnk|appref-ms)$/i.test(file.name);

export function IslandShelf({ state, busy, run, now }: { state: IslandState; busy: boolean; run(action: () => Promise<unknown>): Promise<boolean>; now: number }) {
  const api = window.ogb!.island!, notes = state.notes, ready = !state.error;
  const [draft, setDraft] = useState<Draft>(() => state.draft);
  const [draftError, setDraftError] = useState(''), [pendingDraft, setPendingDraft] = useState<Draft | null>(null);
  const [clear, setClear] = useState(false), [selected, setSelected] = useState(''), [deleting, setDeleting] = useState<string | null>(null), [copied, setCopied] = useState<string | null>(null);
  const editor = useRef<HTMLTextAreaElement>(null), current = useRef(draft), changing = useRef(false);
  const errorId = useId(), active = state.expanded;
  const limitError = draft.text.length > ISLAND_NOTE_MAX_LENGTH ? t('island.noteLength') : '';
  const persist = async (value = current.current) => {
    if (!ready || changing.current || value.text.length > ISLAND_NOTE_MAX_LENGTH) return;
    try { await api.noteDraft(value); if (current.current === value) setDraftError(''); }
    catch { if (current.current === value) setDraftError(t('island.failed')); }
  };
  const changeDraft = (value: Draft) => {
    current.current = value; setDraft(value); setPendingDraft(null);
    void persist(value);
  };

  useEffect(() => { if (!copied) return; const timeout = setTimeout(() => setCopied(null), 1600); return () => clearTimeout(timeout); }, [copied]);
  const focusEditor = () => { if (editor.current?.getClientRects().length && document.hasFocus()) editor.current.focus(); };
  const switchDraft = (value: Draft) => {
    if (value.noteId && value.noteId === current.current.noteId) { focusEditor(); return; }
    const original = notes.find(note => note.id === current.current.noteId);
    const dirty = current.current.noteId ? current.current.text !== original?.text : Boolean(current.current.text.trim());
    if (dirty) setPendingDraft(value); else { changeDraft(value); focusEditor(); }
  };
  const save = async (next = emptyDraft()) => {
    const value = current.current;
    if (busy || !ready || !value.text.trim() || value.text.length > ISLAND_NOTE_MAX_LENGTH) return;
    changing.current = true;
    const ok = await run(() => api.noteSave(value.text, value.noteId ?? undefined));
    changing.current = false;
    if (ok) { changeDraft(next); focusEditor(); } else void persist(value);
  };
  const remove = async (id: string) => {
    const editsThisNote = current.current.noteId === id;
    if (editsThisNote) changing.current = true;
    const ok = await run(() => api.noteRemove(id));
    changing.current = false;
    if (ok) { setDeleting(null); setPendingDraft(value => value?.noteId === id ? null : value); if (editsThisNote) changeDraft(emptyDraft()); }
    else if (editsThisNote) void persist();
  };
  const copy = async (note: IslandNote) => {
    setCopied(null);
    if (await run(async () => {
      if (await copyText(note.text) !== "copied") throw new Error(t('island.failed'));
    })) setCopied(note.id);
  };
  return <div className="island-shelf">
    <section className="island-files" aria-label={t('island.files')}>
      <header className="island-shelf-head"><h2>{t('island.files')}</h2><IslandMenu active={active} label={t('island.fileActions')}>{close => <button type="button" role="menuitem" disabled={busy || !state.files.length} onClick={() => { close(); setClear(true); }}>{t('island.clearFiles')}</button>}</IslandMenu></header>
      {clear && <div className="island-shelf-confirm" role="group" aria-label={t('island.clearFiles')}><span>{t('island.clearFilesConfirm')}</span><button type="button" autoFocus onClick={() => setClear(false)}>{t('common.cancel')}</button><button type="button" disabled={busy} onClick={() => void run(() => api.filesRemove()).then(ok => { if (ok) { setClear(false); setSelected(''); } })}>{t('island.confirmClear')}</button></div>}
      <div className="island-list island-file-list">{state.files.length ? state.files.map(file => {
        const application = isApplication(file), name = application ? file.name.replace(/\.(exe|lnk|appref-ms)$/i, '') : file.name;
        return <div key={file.id} className={`island-file ${selected === file.id ? 'selected' : ''}`}>
          <button type="button" disabled={busy} className="island-file-name" draggable={!file.missing} title={file.missing ? `${file.path}\n${t("island.fileMissingHint")}` : file.path} onClick={event => { if (application && !file.missing) { if (event.detail <= 1) void run(() => api.fileOpen(file.id)); } else setSelected(file.id); }} onDoubleClick={() => { if (!application && !file.missing) void run(() => api.fileOpen(file.id)); }} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); void run(() => file.missing ? api.fileRelocate(file.id) : api.fileOpen(file.id)); } }} onDragStart={event => { event.preventDefault(); void run(() => api.fileDrag(file.id)); }}>
            <FileIcon file={file} /><b>{name}</b>{!file.missing && !application && <small>{file.directory ? t('island.folder') : fileSize(file.size)}</small>}
          </button>
          {file.missing && <button type="button" className="island-file-relocate" disabled={busy} onClick={() => void run(() => api.fileRelocate(file.id))}>{t('island.locateFile')}</button>}
          <IconButton disabled={busy} label={t("island.removeNamed",{name:file.name})} onClick={() => void run(() => api.filesRemove(file.id))}><IslandIcon name="close" size={12} /></IconButton>
        </div>;
      }) : <div className="island-empty"><IslandIcon name="folder" size={28} /><span>{t('island.dropFiles')}</span></div>}</div>
    </section>
    <section className="island-notes" aria-label={t('island.notes')}>
      <header className="island-shelf-head"><h2>{t('island.notes')}</h2><IconButton label={t('island.newNote')} disabled={busy || !ready} onClick={focusEditor}><IslandIcon name="plus" size={16} /></IconButton></header>
      <form className="island-note-editor" noValidate onSubmit={event => { event.preventDefault(); void save(); }}>
        <textarea className="resize-none" ref={editor} aria-label={t('island.noteText')} aria-invalid={Boolean(limitError || draftError)} aria-describedby={limitError || draftError || !ready ? errorId : undefined} value={draft.text} disabled={busy || !ready} placeholder={t('island.notePlaceholder')} onChange={event => changeDraft({ ...current.current, text: event.target.value })} onBlur={() => void persist()} onKeyDown={event => { if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && !event.nativeEvent.isComposing) { event.preventDefault(); void save(); } }} />
        <div className="island-note-editor-actions">{draft.noteId && <button type="button" disabled={busy} onClick={() => switchDraft(emptyDraft())}>{t('island.cancelEdit')}</button>}<button type="submit" aria-label={t("island.saveNote")} className="primary" disabled={busy || !ready || !draft.text.trim() || Boolean(limitError)}>{t('island.save')}</button></div>
        {(limitError || draftError || !ready) && <p className="island-note-error" id={errorId} role="alert">{!ready ? t('island.storageError') : limitError || draftError}</p>}
        {pendingDraft && <div className="island-shelf-confirm" role="group" aria-label={t('island.discardDraft')}><span>{t('island.discardDraft')}</span><button type="button" disabled={busy} onClick={() => setPendingDraft(null)}>{t('island.keepEditing')}</button><button type="button" disabled={busy || !draft.text.trim() || Boolean(limitError)} onClick={() => void save(pendingDraft)}>{t('island.saveContinue')}</button><button type="button" disabled={busy} onClick={() => { changeDraft(pendingDraft); focusEditor(); }}>{t('island.discard')}</button></div>}
      </form>
      <div className="island-notes-list">{notes.map(note => <article className="island-note" key={note.id} data-note-id={note.id}>
        {deleting === note.id ? <div className="island-shelf-confirm" role="group" aria-label={t('island.deleteNote')}><span>{t('island.deleteNoteConfirm')}</span><button type="button" autoFocus onClick={() => setDeleting(null)}>{t('common.cancel')}</button><button type="button" className="danger" disabled={busy} onClick={() => void remove(note.id)}>{t('island.confirmDelete')}</button></div> : <>
          <div className="island-note-body"><p>{note.text}</p><time dateTime={new Date(note.updatedAt).toISOString()} title={new Date(note.updatedAt).toLocaleString(intlLocale())}>{noteTime(note.updatedAt, now)}</time></div>
          <div className="island-note-actions"><IconButton label={copied === note.id ? t('island.copied') : t('island.copyNote')} className={copied === note.id ? 'copied' : ''} disabled={busy} onClick={() => void copy(note)}>{copied === note.id ? <IslandIcon name="check" size={14} /> : <IslandIcon name="copy" size={14} />}</IconButton><IslandMenu active={active} label={t("island.noteActions",{text:note.text.slice(0, 24)})}>{close => <><button type="button" role="menuitem" disabled={busy} onClick={() => { close(); switchDraft({ text: note.text, noteId: note.id }); }}>{t('island.edit')}</button><button type="button" role="menuitem" className="danger" disabled={busy} onClick={() => { close(); setDeleting(note.id); }}>{t('island.deleteNote')}</button></>}</IslandMenu></div>
        </>}
      </article>)}{!notes.length && <p className="island-notes-empty">{t('island.notesEmpty')}</p>}<span className="island-shelf-status" role="status">{copied ? t('island.copied') : ''}</span></div>
    </section>
  </div>;
}

function FileIcon({ file }: { file: IslandFile }) {
  const [icon, setIcon] = useState('');
  useEffect(() => {
    let alive = true; setIcon('');
    if (!file.missing) void window.ogb!.island!.fileIcon(file.id).then(value => { if (alive) setIcon(value); }, () => undefined);
    return () => { alive = false; };
  }, [file.id, file.path, file.missing]);
  return <span className="island-file-icon">{icon ? <img src={icon} alt="" draggable={false} onError={() => setIcon('')} /> : file.directory ? <IslandIcon name="folder" size={32} /> : <IslandIcon name="file" size={32} />}</span>;
}
function fileSize(bytes?: number): string {
  if (bytes === undefined) return t('island.file');
  const units = ['B', 'KB', 'MB', 'GB', 'TB']; let unit = 0;
  while (bytes >= 1024 && unit < units.length - 1) { bytes /= 1024; unit++; }
  return `${Number(bytes.toFixed(unit ? 1 : 0))} ${units[unit]}`;
}
function noteTime(value: number, now: number): string {
  if (now - value < 60000) return t('island.justNow');
  return new Date(value).toDateString() === new Date(now).toDateString() ? new Date(value).toLocaleTimeString(intlLocale(), { hour: '2-digit', minute: '2-digit' }) : new Date(value).toLocaleDateString(intlLocale(), { month: 'numeric', day: 'numeric' });
}
