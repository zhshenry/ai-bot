export interface LiveEventSourceLike {
  onopen: (() => void) | null;
  onerror: (() => void) | null;
  onmessage: ((event: { data: string; lastEventId?: string }) => void) | null;
  close(): void;
}

export async function serverFetch(path: string, init?: RequestInit): Promise<Response> {
  return init ? fetch(path, init) : fetch(path);
}
