import type { ReactNode } from "react";

import { cn } from "@/lib/cn";
import type { ReplyBlock } from "@/lib/formatted-reply";
import { joinedCorners, SIMPLE_BOT_BUBBLE, type BubbleJoin } from "./chat-bubble";

export function ReplyBlocks({ blocks, join, citation, tray, render }: {
  blocks: readonly ReplyBlock[];
  join?: BubbleJoin;
  citation: { messageId: string; ownerType: "bot" | "group"; ownerId: string; threadId: string };
  tray?: ReactNode;
  render: (text: string) => ReactNode;
}) {
  return (
    <div
      data-reply-blocks
      className="flex w-full min-w-0 items-center gap-1.5"
      data-citation-source={citation.messageId}
      data-citation-owner-type={citation.ownerType}
      data-citation-owner={citation.ownerId}
      data-citation-thread={citation.threadId}
    >
      <div className="flex w-full min-w-0 max-w-[var(--chat-card-pct)] flex-col items-start gap-3">
        {blocks.map((block, index) => block.kind === "table"
          ? <div key={index} data-reply-table className="w-full min-w-0">{render(block.text)}</div>
          : <div key={index} data-reply-prose data-chat-bubble="simple" data-reply-bubble className={cn(
            "w-fit min-w-0 max-w-[min(100%,var(--chat-bubble-max))]", SIMPLE_BOT_BUBBLE,
            joinedCorners("start", { above: index === 0 && Boolean(join?.above), below: index === blocks.length - 1 && Boolean(join?.below) }),
          )}>{render(block.text)}</div>)}
      </div>
      {tray}
    </div>
  );
}
