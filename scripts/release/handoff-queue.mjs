import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { relative, resolve } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { hash, inside } from "./runner-io.mjs";

export async function withQueue(root, group, action) {
  const { DatabaseSync } = await import("node:sqlite");
  const directory = inside(root, ".aibot-scratch/verify-evidence/handoff-queue");
  mkdirSync(directory, {recursive: true});
  const db = new DatabaseSync(resolve(directory, hash(group) + ".sqlite"));
  try {
    for (;;) {
      try { db.exec("BEGIN IMMEDIATE"); break; }
      catch (error) {
        if (error.errcode !== 5) throw error;
        await pause(500);
      }
    }
    db.exec("CREATE TABLE IF NOT EXISTS receipts(path TEXT PRIMARY KEY, digest TEXT)");
    const receipts = [];
    for (const row of db.prepare("SELECT path,digest FROM receipts").all()) {
      const file = inside(root, row.path);
      if (!existsSync(file)) {
        db.prepare("DELETE FROM receipts WHERE path = ?").run(row.path);
        continue;
      }
      if (hash(readFileSync(file)) !== row.digest) throw new Error("Queued handoff receipt changed: " + row.path);
      receipts.push(file);
    }
    const result = await action(receipts, file => {
      const path = relative(root, file).replaceAll("\\", "/");
      if (inside(root, path) !== resolve(file)) throw new Error("Unexpected handoff output.");
      db.prepare("INSERT INTO receipts VALUES (?,?)").run(path, hash(readFileSync(file)));
    });
    db.exec("COMMIT");
    return result;
  } finally { db.close(); }
}
