import type { MemoryModelRun } from "../shared/memory-model.ts";
export interface TidyReport {
  at: number;
  expired: number;
  duplicates: number;
  superseded: number;
  deferred: number;
  organized?: number;
  contradictionsChecked: boolean;
  topicChecks?: number;
  topicsDeferred?: number;
  note?: string;
}

export interface CaptureReport {
  at: number;
  added: number;
  topics: number;
  aboutMe: number;
  organized?: number;
  note?: string;
}

export interface DreamReport {
  at: number;
  conversations: number;
  segments?: number;
  learned: { text: string; where: string }[];
  outdated: { was: string; now: string }[];
  ideas: string[];
  aboutMe: number;
  note?: string;
}

export interface UpkeepState {
  bots: Record<string, {
    lastTidy?: TidyReport;
    lastCapture?: CaptureReport;
    reviewedSources?: string[];
    core?: string[];
    topicCursor?: string;
    lastDream?: DreamReport;
    lastModel?: MemoryModelRun;
    /** The last time a dream's model call answered: the next dream reads the chats after it. */
    dreamedTo?: number;
    dreamCursors?: Record<string, string>;
  }>;
}
