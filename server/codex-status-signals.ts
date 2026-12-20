import { createHash } from "node:crypto";
import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { join, relative } from "node:path";
import { DATA_DIR } from "./config.ts";

const signals = ["submitted", "approvalRequested", "questionAsked", "questionAnswered", "modelFailed", "modelResponded", "stopObserved", "interruptObserved"];
const maxBytes = 256 * 1024;
const lifetime = 10 * 60 * 1000;
const hash = (text: string) => createHash("sha256").update(text).digest("hex");

export function statusDirectory(source: string) {
  return join(realpathSync(DATA_DIR), "codex-status", source);
}

function localFile(directory: string, name: string, limit: number) {
  const path = join(directory, name);
  const stat = lstatSync(path);
  if (!stat.isFile() || stat.nlink !== 1 || stat.size > limit || relative(path, realpathSync(path))) throw Error("Invalid status file.");
  return readFileSync(path, "utf8");
}

export function statusRegistration(directory: string) {
  try {
    const key = localFile(directory, "account", 64);
    if (/^[a-f0-9]{64}$/.test(key)) return key;
  } catch { /* No verified installation. */ }
}

export function recentCodexSignals(directory: string, account: string) {
  if (statusRegistration(directory) !== account) return;
  const now = Date.now();
  const entries = new Map<string, Map<string, number>>();
  try {
    for (const line of localFile(directory, "activity", maxBytes + 4096).split("\n")) {
      const [id, event, stamp] = line.split(" ");
      const at = Number(stamp);
      if (!/^[a-f0-9]{64}$/.test(id) || !signals.includes(event) || !Number.isSafeInteger(at) || at > now || now - at > lifetime) continue;
      const seen = entries.get(id) ?? new Map<string, number>();
      seen.set(event, Math.max(at, seen.get(event) ?? 0));
      entries.set(id, seen);
    }
  } catch { return; }
  return (threadId: string, turnId: string) => {
    const seen = entries.get(hash(JSON.stringify([threadId, turnId])));
    if (!seen?.size) return;
    return [...seen].map(([event, stamp]) => ({ event, observedAt: new Date(stamp).toISOString() }));
  };
}

// Codex passes potentially sensitive prompts and tool arguments to hooks. Only these event codes and a hashed turn key may leave the process.
export function codexStatusHook(directory: string) {
  return `const fs = require("node:fs"), path = require("node:path"), crypto = require("node:crypto");
try {
  const { session_id, turn_id, hook_event_name, tool_name, status } = JSON.parse(fs.readFileSync(0, "utf8"));
  const question = /(^|[._])request_user_input$/.test(tool_name);
  const event = new Map([
    ["UserPromptSubmit", "submitted"], ["PermissionRequest", "approvalRequested"],
    ["PreToolUse", question && "questionAsked"], ["PostToolUse", question && "questionAnswered"],
    ["PostModelRequest", status === "failed" ? "modelFailed" : status === "completed" && "modelResponded"],
    ["Stop", "stopObserved"], ["Interrupt", "interruptObserved"]
  ]).get(hook_event_name);
  if (!event || ![session_id, turn_id].every(id => typeof id === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(id))) return;
  const directory = ${JSON.stringify(directory)};
  if (path.relative(directory, fs.realpathSync(directory))) return;
  const enabled = fs.lstatSync(path.join(directory, "account"));
  if (!enabled.isFile() || enabled.nlink !== 1 || enabled.size !== 64) return;
  const file = path.join(directory, "activity");
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  if (stat && (!stat.isFile() || stat.nlink !== 1)) return;
  if (stat && stat.size >= ${maxBytes}) fs.unlinkSync(file);
  const id = crypto.createHash("sha256").update(JSON.stringify([session_id, turn_id])).digest("hex");
  fs.appendFileSync(file, id + " " + event + " " + Date.now() + "\\n", { mode: 0o600 });
} catch {}
`;
}
