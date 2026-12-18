import { useEffect, useRef, useState } from "react";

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
  const [state, setState] = useState<{ botId: string; mine: boolean; docs: MemoryDoc[] | null; error: boolean }>({ botId: bot.id, mine, docs: null, error: false });
  const version = useRef(0);
  const memoryOn = bot.memoryEnabled !== false;

  const read = async (botId: string, cancelled?: () => boolean) => {
    const request = ++version.current;
    try {
      const docs = await readDocs(botId, mine, includeTopics);
      if (request === version.current && !cancelled?.()) setState({ botId, mine, docs, error: false });
    } catch {
      if (request === version.current && !cancelled?.()) setState((previous) => previous.botId === botId && previous.mine === mine && previous.docs ? previous : { botId, mine, docs: null, error: true });
    }
  };

  const busy = Boolean(bot.busy);
  useEffect(() => {
    if (!memoryOn) return;
    let cancelled = false;
    void read(bot.id, () => cancelled);
    return () => { cancelled = true; };
  }, [bot.id, memoryOn, busy, mine, includeTopics]);

  const own = state.botId === bot.id && state.mine === mine;
  return {
    docs: own ? state.docs : null,
    error: own && state.error,
    mine,
    setDoc: (doc) => {
      ++version.current;
      setState((current) => {
        if (current.botId !== bot.id || current.mine !== mine) return current;
        const docs = [...(current.docs ?? [])];
        const index = docs.findIndex((item) => item.path === doc.path);
        if (index < 0) docs.push(doc);
        else docs[index] = doc;
        return { ...current, docs, error: false };
      });
    },
    reload: () => read(bot.id),
  };
}
