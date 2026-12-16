export const MEMORY_EXCLUSIONS = "Never store polling checkpoints, cursors, dedup keys, progress counters, message streams or work logs as facts or topics.";
export const CHECKPOINT_REFUSAL = "This is task progress. Use routine_state_read then routine_state_update during the task. If unavailable, report the block; do not substitute memory.";

export function isTaskCheckpoint(text: unknown): boolean {
  if (typeof text !== "string") return false;
  const normalized = text.normalize("NFKC");
  return /(?:巡检水位|检查水位|(?:polling|sync)[ _-]?(?:checkpoint|watermark)|last[ _-]?(?:seen|read|processed)[ _-]?(?:message[ _-]?)?id|dedup[ _-]?key|next[ _-]?cursor|上次(?:已读|巡检|检查|处理)(?:到的?)?消息\s*ID)["']?\s*[:=]\s*\S/iu.test(normalized)
    || /(?:巡检|已看会话|已检查会话|polling|watermark)/iu.test(normalized) && /(?:max[ _-]?id|cursor|水位|游标)["']?\s*[:=]\s*\S/iu.test(normalized);
}
