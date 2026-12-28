// The tools that put something the person sees into the chat: widgets and pages shown inline.
import { APP_TOOL_DEFINITIONS, INTERACTIVE_APP_DESCRIPTION } from "./agents-app-tools.ts";

import { WIDGET_TOOL_DEFINITIONS, INTERACTIVE_WIDGET_DESCRIPTION } from "./agents-widget-tools.ts";

export const CHAT_CARD_TOOL_DEFINITIONS = [...WIDGET_TOOL_DEFINITIONS, ...APP_TOOL_DEFINITIONS];
export const INTERACTIVE_CARD_DESCRIPTIONS = new Map([
  ["show_widget", INTERACTIVE_WIDGET_DESCRIPTION],
  ["show_html", INTERACTIVE_APP_DESCRIPTION],
]);
