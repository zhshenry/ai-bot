export interface SendHistory {
  note(sendId: string): void;
  has(sendId: string | undefined): boolean;
}

export function createSendHistory(limit = 500): SendHistory {
  const ids = new Set<string>();
  return {
    note(sendId) {
      ids.delete(sendId);
      ids.add(sendId);
      for (const oldest of ids) {
        if (ids.size <= limit) break;
        ids.delete(oldest);
      }
    },
    has: (sendId) => sendId !== undefined && ids.has(sendId),
  };
}
