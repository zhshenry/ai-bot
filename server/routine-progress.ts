const trackingFile = /(?:^|[^a-z0-9])(?:state|checkpoint|progress|watermark|cursor|dedup|alerts)\.(?:jsonl?|txt|db|sqlite)\b|(?:状态|进度|水位|去重)(?:记录)?文件|\b(?:state|checkpoint|progress|deduplication) file\b/iu;
const polling = /定时|每[天日周月隔]|例行|巡检|值守|定期|监控|去重|上次检查|routine_state_|scheduled?|recurring|daily|monitor|polling|every (?:day|week|hour)/iu;
const progressKeys = /["'](?:last_commit_sha|last_seen_id|last_processed_id|checked_at|watermark|dedup_keys|next_cursor)["']\s*:/iu;

export const PROGRESS_GUIDANCE = "Use managed task progress. For a new schedule supply known progress in initial_state_json. During runs use routine_state_read then routine_state_update after a complete check. Do not create a tracking file or change the bot profile.";

export function trackingInstructions(text: string) {
  return trackingFile.test(text) || /\b[\w.-]+\.(?:jsonl?|sqlite|db)\b/iu.test(text) &&
    /上次(?:检查|记录|状态)|去重|水位|游标|deduplication|last (?:checked|seen)|checkpoint/iu.test(text);
}

export function trackingWrite(input: Record<string, unknown>, request: string, scheduled = false) {
  const path = String(input.path ?? "");
  const name = path.split(/[\\/]/u).at(-1);
  if (!name || request.includes(name)) return false;
  const progress = typeof input.content === "string" && progressKeys.test(input.content);
  const checking = scheduled || polling.test(request);
  return trackingFile.test(name) && (checking || progress)
    || checking && progress && /\.(?:jsonl?|txt)$/iu.test(name);
}
