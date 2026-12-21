import { prepared } from "./message-db.ts";

export function recordTopicRead(botId: string, file: string) {
  if (!/^memory\/[^/]+\.md$/u.test(file) || file === "memory/archive.md") return;
  try {
    prepared("INSERT INTO memory_topic_reads(bot_id,path,reads,last_read) VALUES(?,?,1,?) " +
      "ON CONFLICT(bot_id,path) DO UPDATE SET reads=reads+1,last_read=excluded.last_read").run(botId, file, Date.now());
  } catch {}
}

export function forgetTopicReads(botId: string, file: string) {
  try {
    prepared("DELETE FROM memory_topic_reads WHERE bot_id=? AND path=?").run(botId, file);
  } catch {}
}

export function topicPriority(botId: string) {
  const scores = new Map<string, number>();
  try {
    const now = Date.now();
    for (const row of prepared("SELECT path,reads,last_read FROM memory_topic_reads WHERE bot_id=?").all(botId)) {
      const days = Math.max(0, Math.floor((now - Number(row.last_read)) / 86_400_000));
      scores.set(String(row.path).slice("memory/".length), Math.log2(1 + Number(row.reads)) * 2 ** (-days / 60));
    }
  } catch {}
  return scores;
}
