import { lazy, type ComponentType } from "react";
import type { UiAnswer } from "../../shared/intelligent-ui";

type Block = Extract<NonNullable<UiAnswer["blocks"]>[number], {kind: "interactive"}>;

export type InlineProps = { block: Block; identity: string; threadId?: string; messageId?: string; canContinue?: boolean };
export const interactiveReply: { Card?: ComponentType<InlineProps> } = {};
export const IntelligentCard = lazy(() => import("../intelligent-ui/Inline"));
