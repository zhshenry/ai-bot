import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { DATA_DIR } from "./config.ts";
import { writeFileAtomic } from "./atomic.ts";

export interface NativeConversationQuery {
  application: string;
  action: "list" | "read" | "inspect" | "bind" | "unbind" | "bindings";
  threadId?: string;
  cursor?: string;
  limit?: number;
}
export interface NativeConversation {
  id: string;
  title: string;
  cwd: string;
  model?: string;
  modelProvider?: string;
  status: string;
  ephemeral: boolean;
  updatedAt?: number;
}
export interface NativeHistory {
  capabilities?: { read: boolean; resume: boolean };
  threads?: NativeConversation[];
  thread?: NativeConversation;
  turns?: Array<{ id: string; messages: Array<{ role: string; text: string }> }>;
  nextCursor?: string | null;
  truncated?: boolean;
}
interface Binding { application: string; source: string; thread: NativeConversation }
const running = new Set<string>();
const hash = (value: string) => createHash("sha256").update(value).digest("hex");

export function nativeConversationSource(home: string): string {
  let path = resolve(home);
  try { path = realpathSync(path); } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
  return hash(process.platform === "win32" ? path.toLowerCase() : path);
}
function bindingFile(botId: string): string {
  if (!botId) throw new Error("Native conversation bindings require a Bot identity.");
  return join(DATA_DIR, "native-conversations", `${hash(botId)}.json`);
}
function bindings(botId: string): Binding[] {
  try {
    const value: unknown = JSON.parse(readFileSync(bindingFile(botId), "utf8"));
    if (!Array.isArray(value) || value.some(row => typeof row?.application !== "string" || typeof row?.source !== "string" || typeof row?.thread?.id !== "string")) throw new Error("Invalid native bindings");
    return value;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw new Error("Could not read this Bot's native conversation bindings.");
  }
}
export const nativeBindings = (botId: string, application: string, source: string) => bindings(botId)
  .filter(row => row.application === application && row.source === source).map(row => row.thread);

export function setNativeBinding(botId: string, application: string, source: string, thread: NativeConversation, bound: boolean): void {
  const file = bindingFile(botId), value = bindings(botId).filter(row => row.application !== application || row.source !== source || row.thread.id !== thread.id);
  if (bound) value.push({ application, source, thread });
  mkdirSync(dirname(file), { recursive: true });
  writeFileAtomic(file, JSON.stringify(value), { mode: 0o600 });
}
export function assertNativeConversation(thread: NativeConversation): void {
  if (thread.ephemeral || !thread.id || !thread.cwd || !thread.model) throw new Error("This engine did not expose the original session, project and model. It cannot be bound or continued safely.");
  if (thread.status === "unknown") throw new Error("The engine did not expose the conversation state. Continuation readiness is unverified; check the original runtime before sending.");
  if (thread.status !== "idle" && thread.status !== "notLoaded") throw new Error("This native conversation is busy. Finish its current task before handing it over.");
}
export function lockNativeConversation(source: string, id: string): () => void {
  const key = `${source}:${id}`;
  if (running.has(key)) throw new Error("This native conversation is already running through AI Bot.");
  running.add(key);
  return () => { running.delete(key); };
}
