import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { basename, isAbsolute, join, normalize } from "node:path";

const LIMIT = 200;
const noteText = value => {
  if (typeof value !== "string" || value.length > 20_000) throw new Error("island.noteLength");
  return value;
};
const displayDefaults = { hoverPreview: true, reducedMotion: false, hideFullscreen: true, topOffset: 0, clearFilesOnExit: false };
const settings = input => {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("island.invalidSettings");
  const next = { ...displayDefaults, ...input };
  const flags = ["enabled", "pinned", "hoverPreview", "reducedMotion", "hideFullscreen", "clearFilesOnExit"];
  if (Object.keys(next).some(key => ![...flags, "dock", "displayId", "topOffset"].includes(key))
    || flags.some(key => typeof next[key] !== "boolean") || !["top", "left", "right"].includes(next.dock)
    || next.displayId !== null && !Number.isInteger(next.displayId)
    || !Number.isInteger(next.topOffset) || next.topOffset < 0 || next.topOffset > 300) throw new Error("island.invalidSettings");
  return next;
};
const pathKey = path => process.platform === "win32" ? path.toLowerCase() : path;
export class IslandStore {
  error = "";
  constructor(directory, clock = Date.now) {
    this.clock = clock;
    this.path = join(directory, "desktop-island.json");
    this.data = { settings: settings({ enabled: false, dock: "top", displayId: null, pinned: false }), files: [], notes: [], draft: { text: "", noteId: null } };
    if (existsSync(this.path)) {
      try {
        const saved = JSON.parse(readFileSync(this.path, "utf8"));
        saved.settings = settings(saved.settings);
        if (!Array.isArray(saved.files) || saved.files.length > LIMIT || saved.files.some(file => typeof file.id !== "string" || typeof file.path !== "string" || !isAbsolute(file.path) || typeof file.name !== "string" || typeof file.directory !== "boolean" || !Number.isFinite(file.addedAt))) throw new Error();
        if (!Array.isArray(saved.notes) || saved.notes.length > LIMIT || saved.notes.some(note => typeof note.id !== "string" || !noteText(note.text).trim() || !Number.isFinite(note.createdAt) || !Number.isFinite(note.updatedAt))) throw new Error();
        this.checkDraft(saved.draft, saved.notes);
        this.data = saved;
      } catch { this.error = "island.storageError"; }
    }
  }
  get settings() { return { ...this.data.settings }; }
  read() {
    return { ...structuredClone(this.data), ...(this.error ? { error: this.error } : {}), files: this.data.files.map(file => {
      try { const stat = statSync(file.path); return { ...file, missing: false, ...(stat.isFile() ? { size: stat.size } : {}) }; }
      catch { return { ...file, missing: true }; }
    }) };
  }
  commit(data) {
    if (this.error) throw new Error(this.error);
    mkdirSync(join(this.path, ".."), { recursive: true });
    writeFileSync(this.path + ".tmp", JSON.stringify(data), { mode: 0o600 });
    renameSync(this.path + ".tmp", this.path);
    this.data = data;
    return this.read();
  }
  patch(input) {
    const next = structuredClone(this.data);
    next.settings = settings({ ...next.settings, ...input });
    return this.commit(next);
  }
  file(id) {
    const file = this.data.files.find(item => item.id === id);
    if (!file) throw new Error("island.fileMissing");
    return file;
  }
  addFiles(paths) {
    if (!Array.isArray(paths) || paths.length > LIMIT || paths.some(path => typeof path !== "string" || !isAbsolute(path) || path.length > 32768)) throw new Error("island.invalidFiles");
    const next = structuredClone(this.data);
    for (const value of paths) {
      const path = normalize(value);
      if (next.files.some(file => pathKey(file.path) === pathKey(path))) continue;
      const stat = statSync(path);
      if (!stat.isFile() && !stat.isDirectory()) throw new Error("island.invalidFiles");
      next.files.unshift({ id: randomUUID(), path, name: basename(path), directory: stat.isDirectory(), addedAt: this.clock() });
    }
    if (next.files.length > LIMIT) throw new Error("island.fileLimit");
    return this.commit(next);
  }
  relocate(id, value) {
    this.file(id);
    if (typeof value !== "string" || !isAbsolute(value)) throw new Error("island.invalidFiles");
    const path = normalize(value), stat = statSync(path);
    if (!stat.isFile() && !stat.isDirectory()) throw new Error("island.invalidFiles");
    const next = structuredClone(this.data);
    next.files = next.files.filter(file => file.id === id || pathKey(file.path) !== pathKey(path)).map(file => file.id === id ? { ...file, path, name: basename(path), directory: stat.isDirectory() } : file);
    return this.commit(next);
  }
  removeFiles(id) {
    if (id !== undefined) this.file(id);
    return this.commit({ ...structuredClone(this.data), files: id === undefined ? [] : this.data.files.filter(file => file.id !== id) });
  }
  checkDraft(draft, notes = this.data.notes) {
    if (!draft || typeof draft !== "object" || Object.keys(draft).some(key => !["text", "noteId"].includes(key))) throw new Error("island.invalidDraft");
    noteText(draft.text);
    if (draft.noteId !== null && !notes.some(note => note.id === draft.noteId)) throw new Error("island.noteMissing");
  }
  draft(input) {
    this.checkDraft(input);
    return this.commit({ ...structuredClone(this.data), draft: { text: input.text, noteId: input.noteId } });
  }
  saveNote(value, id) {
    const text = noteText(value), next = structuredClone(this.data), now = this.clock();
    if (!text.trim()) throw new Error("island.emptyNote");
    if (id !== undefined) {
      if (!next.notes.some(note => note.id === id)) throw new Error("island.noteMissing");
      next.notes = next.notes.map(note => note.id === id ? { ...note, text, updatedAt: now } : note);
    } else {
      if (next.notes.length >= LIMIT) throw new Error("island.noteLimit");
      next.notes.unshift({ id: randomUUID(), text, createdAt: now, updatedAt: now });
    }
    next.draft = { text: "", noteId: null };
    return this.commit(next);
  }
  removeNote(id) {
    const next = structuredClone(this.data);
    if (!next.notes.some(note => note.id === id)) throw new Error("island.noteMissing");
    next.notes = next.notes.filter(note => note.id !== id);
    if (next.draft.noteId === id) next.draft = { text: "", noteId: null };
    return this.commit(next);
  }
}
