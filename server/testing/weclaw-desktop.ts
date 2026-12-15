import type { DatabaseSync } from "node:sqlite";

export function createWeclawMappingTable(database: DatabaseSync): void {
  database.exec(`CREATE TABLE AgentSession (
    agent_id TEXT NOT NULL, groupId TEXT NOT NULL DEFAULT 'default', session_id TEXT NOT NULL,
    directory TEXT NOT NULL DEFAULT '', CreateTime TEXT DEFAULT '', UpdateTime TEXT DEFAULT '',
    trust_mode TEXT NOT NULL DEFAULT 'default', scenario_id TEXT NOT NULL DEFAULT '',
    PRIMARY KEY (agent_id, groupId));
    CREATE UNIQUE INDEX idx_agent_session_session_id ON AgentSession(session_id);`);
}

export function createWeclawChatTable(database: DatabaseSync): void {
  database.exec(`CREATE TABLE "Chat" (
    "Id" varchar(40), "Uuid" varchar(40), "Title" varchar(1000), "CreateTime" varchar(22),
    "EndTime" varchar(22), "Answer" varchar(2500) DEFAULT '', "IsTop" INT, "Type" INT,
    "TypeId" TEXT, "ProjectId" varchar(64), "CreatedFrom" INTEGER, "ChatMode" TEXT,
    PRIMARY KEY ("Id", "Uuid"));`);
}
