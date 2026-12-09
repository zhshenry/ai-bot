import { DatabaseSync } from "node:sqlite";

export function createHistoryDatabase(file: string): void {
  const database = new DatabaseSync(file);
  database.exec(`PRAGMA user_version = 1;
    CREATE TABLE session (id TEXT PRIMARY KEY, title TEXT NOT NULL, directory TEXT NOT NULL, time_created INTEGER NOT NULL, time_updated INTEGER NOT NULL);
    CREATE TABLE message (id TEXT PRIMARY KEY, session_id TEXT NOT NULL, role TEXT NOT NULL, parent_id TEXT, finish TEXT, error TEXT, time_created INTEGER NOT NULL, time_completed INTEGER);
    CREATE TABLE part (id TEXT PRIMARY KEY, message_id TEXT NOT NULL, type TEXT NOT NULL, text TEXT);`);
  database.close();
}
