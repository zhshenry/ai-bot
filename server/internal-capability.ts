import type { LocalVmTarget } from "./container-computer.ts";
import type { ExternalRuntimeGrant } from "./external-runtime.ts";
import type { DesktopPeerId } from "../shared/desktop-peer.ts";

/** Identity and route family are issued by the host for one active turn. */
export type InternalCapability = {
  botId: string;
  threadId: string;
  generation: string;
  depth: number;
  kind: "agents" | "connectors" | "computer" | "browser" | "hooks" | "data" | "email" | "workbuddy" | "codeai" | "desktop" | "lent";
  skillAuthoring: boolean;
  createdBots: number;
  createdRooms?: number;
  openedRoomThreads?: number;
  openedThreads: number;
  orphanExpiresAt: number;
  localVmTarget?: LocalVmTarget;
  teamComputerId?: string;
  /** Set only by the harness at attach; null creates or wakes the Boat on its first call. */
  boxId?: string | null;
  browserSession?: string;
  roomHandoffId?: string;
  attachedFiles?: number;
  /** Saved files outside conversation folders are deliverable only on a personal host. */
  deliversSavedFiles?: boolean;
  turnStartedAt?: number;
  roomPosts?: number;
  delegatedThisTurn?: Set<string>;
  externalRuntime?: ExternalRuntimeGrant;
  connectorsFor?: string;
  gmailDrafts?: Set<string>;
  workbuddyRevision?: string;
  workbuddyLocalRevision?: string;
  codeaiRevision?: string;
  desktopRevision?: string;
  desktopAppId?: DesktopPeerId;
};
