/** The newest message and activity stamp a reader received; a read acknowledgement cannot include newer work. */
export interface ThreadReadVersion {
  messageId: string | null;
  updatedAt: number;
  contentHash: string;
}
