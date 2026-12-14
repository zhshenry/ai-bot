import { randomUUID } from "node:crypto";
import { existsSync, lstatSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import Papa from "papaparse";
import type { RoutineActionResult } from "../../shared/routine-app-action.ts";
import { renameWithRetry } from "../atomic.ts";

const HEADER = ["date", "status", "auto_claimed", "reward", "note"];
const FILE = "checkin-log-main.csv";
const MAX_BYTES = 2 * 1024 * 1024;

function priority(row: string[]): number {
  return row[1] === "claimed" ? row[2] === "1" ? 4 : 3 : row[1] === "pending" ? 2 : 1;
}

export function syncWorkBuddyCsv(workspace: string, result: RoutineActionResult): void {
  if (!result.period || !lstatSync(workspace).isDirectory() || !lstatSync(join(workspace, "..")).isDirectory()) throw new Error("Check-in CSV workspace unavailable");
  const name = result.connectionId === "workbuddy-desktop" ? FILE : `${result.connectionId === "qoder-cn-desktop" ? "qoder" : "trae-cn"}-checkin-log-main.csv`;
  const file = join(workspace, name);
  const stat = lstatSync(file, { throwIfNoEntry: false });
  if (stat && (!stat.isFile() || stat.size > MAX_BYTES)) throw new Error("Check-in CSV is not a supported file");
  const source = stat ? new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(readFileSync(file)) : "";
  const bom = source.startsWith("\uFEFF") ? "\uFEFF" : "";
  const parsed = Papa.parse<string[]>(source.slice(bom.length), { delimiter: ",", skipEmptyLines: true });
  const rows = parsed.data.length ? parsed.data : [HEADER];
  if (parsed.errors.length || rows[0].join(",") !== HEADER.join(",") || rows.some(row => row.length !== HEADER.length)) throw new Error("Check-in CSV has an unexpected format");

  const claimed = result.status === "succeeded" || result.status === "already-completed";
  const status = claimed ? "claimed" : result.status === "unknown" ? "pending" : result.reason === "activity-unavailable" ? "unavailable" : "ready";
  const provider = result.connectionId === "workbuddy-desktop" ? "WorkBuddy" : result.connectionId === "qoder-cn-desktop" ? "Qoder CN" : "TRAE CN";
  const notes = { claimed: result.claimedThisRun ? `Scheduled Bot. ${provider} confirmed the claim.` : "Scheduled Bot. Already checked in.", pending: "Scheduled Bot. Claim result needs a status check.", unavailable: "Scheduled Bot. Check-in unavailable.", ready: "Scheduled Bot. Awaiting claim." };
  const row = [result.period, status, result.claimedThisRun ? "1" : "0", result.reward == null ? "" : String(result.reward), notes[status]];
  const existing = rows.findIndex(entry => entry[0] === result.period);
  if (existing < 0) rows.push(row);
  else {
    const entry = rows[existing];
    if (priority(entry) > priority(row) || entry[1] === "claimed" && priority(entry) === priority(row)) return;
    if (entry.every((value, index) => value === row[index])) return;
    rows[existing] = row;
  }
  const newline = parsed.meta.linebreak || "\r\n";
  const temporary = join(workspace, `.${name}.${randomUUID()}.tmp`);
  try {
    writeFileSync(temporary, bom + Papa.unparse(rows, { newline }) + newline, { flag: "wx", mode: stat ? stat.mode & 0o777 : 0o600, flush: true });
    renameWithRetry(temporary, file, (from, to) => {
      const current = lstatSync(to, { throwIfNoEntry: false });
      if (current?.ino !== stat?.ino || current?.size !== stat?.size || current?.mtimeMs !== stat?.mtimeMs || current?.ctimeMs !== stat?.ctimeMs) throw new Error("Check-in CSV changed during the update");
      renameSync(from, to);
    });
  } finally {
    if (existsSync(temporary)) unlinkSync(temporary);
  }
}
