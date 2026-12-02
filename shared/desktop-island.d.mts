export type IslandFile = { id: string; path: string; name: string; directory: boolean; addedAt: number; missing?: boolean; size?: number };
export type IslandNote = { id: string; text: string; createdAt: number; updatedAt: number };
export type IslandDraft = { text: string; noteId: string | null };
export type IslandSettings = { enabled: boolean; dock: "top" | "left" | "right"; displayId: number | null; pinned: boolean; hoverPreview: boolean; reducedMotion: boolean; hideFullscreen: boolean; clearFilesOnExit: boolean };
export type IslandState = { settings: IslandSettings; files: IslandFile[]; notes: IslandNote[]; draft: IslandDraft; expanded: boolean; page: "shelf" | "messages"; chatPinned: boolean; chatRequest: number; layoutVersion?: number; fullscreenDetection: boolean; displays: { id: number; label: string }[]; error?: string };
export interface IslandBridge {
  state(): Promise<IslandState>;
  /** Presents this renderer's current layout after it is painted; stale versions cannot reveal a newer layout. */
  painted?(layoutVersion: number): Promise<void>;
  patch(settings: Partial<IslandSettings>): Promise<IslandState>;
  navigate(destination: "settings" | "main", botId?: string, threadId?: string): Promise<void>;
  expand(expanded: boolean, reducedMotion?: boolean): Promise<void>;
  page(page: "shelf" | "messages"): Promise<void>;
  chat(action: "show" | "hide" | "pin"): Promise<void>;
  onChanged(listener: (state: IslandState) => void): () => void;
  filesAdd(paths?: string[], directory?: boolean): Promise<void>;
  filePath(file: File): string;
  fileOpen(id: string): Promise<void>;
  fileIcon(id: string): Promise<string>;
  fileDrag(id: string): Promise<void>;
  fileRelocate(id: string): Promise<void>;
  filesRemove(id?: string): Promise<void>;
  noteDraft(draft: IslandDraft): Promise<void>;
  noteSave(text: string, id?: string): Promise<void>;
  noteRemove(id: string): Promise<void>;
}
