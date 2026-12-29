export interface SearchHit {
  botId?: string;
  groupId?: string;
  name: string;
  threadId: string;
  task?: string;
  messageId: string;
  role: string;
  kind: string;
  from?: string;
  at: number;
  snippet: string;
  matchStart: number;
  matchLength: number;
  onActivePath: boolean;
}

export function visibleSearchHits(hits: SearchHit[], showTools: boolean) {
  return showTools ? hits : hits.filter(hit => hit.kind !== "activity");
}
