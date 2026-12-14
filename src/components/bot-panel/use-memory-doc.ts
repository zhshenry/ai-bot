import { useEffect, useState } from "react";

import { fetchMemoryDoc, fetchMemoryOverview, MEMORY_INDEX, type MemoryDoc } from "@/lib/memory";
import type { Bot } from "@/state/store";
import { useStoreSelector } from "@/state/store-select";

export interface MemoryNotesState {
  docs: MemoryDoc[] | null;
  error: boolean;
  mine: boolean;
  setDoc: (doc: MemoryDoc) => void;
  reload: () => Promise<void>;
}

async function readDocs(botId: string, mine: boolean, includeTopics: boolean): Promise<MemoryDoc[]> {
  if (!mine && !includeTopics) return [await fetchMemoryDoc(botId, MEMORY_INDEX)];
  const overview = await fetchMemoryOverview(botId, mine);
  const topics = overview.topics.filter((topic) => topic.path !== "memory/archive.md");
  return Promise.all([MEMORY_INDEX, ...topics.map((topic) => topic.path)].map((path) => fetchMemoryDoc(botId, path, mine)));
}

export function useMemoryDoc(bot: Pick<Bot, "id" | "memoryEnabled" | "busy">, includeTopics = false): MemoryNotesState {
  const mine = useStoreSelector((state) => Boolean(state.config?.team));
  const [state, setState] = useState<{ botId: string; docs: MemoryDoc[] | null; error: boolean }>({ botId: bot.id, docs: null, error: false });
  const memoryOn = bot.memoryEnabled !== false;

  const read = async (botId: string, cancelled?: () => boolean) => {
    try {
      const docs = await readDocs(botId, mine, includeTopics);
      if (!cancelled?.()) setState({ botId, docs, error: false });
    } catch {
      if (!cancelled?.()) setState({ botId, docs: null, error: true });
    }
  };

  const busy = Boolean(bot.busy);
  useEffect(() => {
    if (!memoryOn) return;
    let cancelled = false;
    void read(bot.id, () => cancelled);
    return () => { cancelled = true; };
  }, [bot.id, memoryOn, busy, mine, includeTopics]);

  const own = state.botId === bot.id;
  return {
    docs: own ? state.docs : null,
    error: own && state.error,
    mine,
    setDoc: (doc) => setState((current) => ({
      ...current,
      botId: bot.id,
      docs: (current.botId === bot.id ? current.docs ?? [] : []).map((existing) => existing.path === doc.path ? doc : existing),
      error: false,
    })),
    reload: () => read(bot.id),
  };
}
