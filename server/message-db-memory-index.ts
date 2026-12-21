import type { DatabaseSync } from "node:sqlite";

import { ensureSearchIndex } from "./cjk-search.ts";

export function ensureMemoryIndex(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS memory_files (
      bot_id TEXT NOT NULL,
      path TEXT NOT NULL,
      text TEXT NOT NULL,
      mtime_ms INTEGER NOT NULL,
      bytes INTEGER NOT NULL,
      PRIMARY KEY (bot_id, path)
    );
    CREATE TABLE IF NOT EXISTS memory_topic_reads (
      bot_id TEXT NOT NULL,
      path TEXT NOT NULL,
      reads INTEGER NOT NULL,
      last_read INTEGER NOT NULL,
      PRIMARY KEY (bot_id, path)
    );
    CREATE TRIGGER IF NOT EXISTS memory_topic_forget AFTER DELETE ON memory_files BEGIN
      DELETE FROM memory_topic_reads WHERE bot_id = old.bot_id AND path = old.path;
    END;
  `);
  ensureSearchIndex(db, { table: "memory_files", fts: "memory_fts", view: "memory_search", triggerPrefix: "memory_fts" });
}
