import { readFileSync } from "node:fs";
import { switchConnector } from "../connector-packages/runtime.ts";

export const oldAdapter = '(op, input) => op === "message-page" ? input.fields[0] ?? null : null';
export const queryAdapter = process.env.AI_BOT_TEST_WELINK_ADAPTER
  ? readFileSync(process.env.AI_BOT_TEST_WELINK_ADAPTER, "utf8")
  : `(op, data) => {
    if (op === "message-page") return data.fields[0] ?? null;
    if (op === "im-policy") return { help: "query-history-message with messages.targets", pageSize: 3,
      intervalMs: 300, pagesPerBatch: 48, pagesPerChat: 8,
      counts: { "query-history-message": "--query-count", "query-recent-conversation": "--count" } };
    if (op !== "im-page") throw Error();
    const { previous, current, seen, mode, complete } = data;
    const keep = [], head = [], edited = [];
    for (const [i, item] of current.entries()) {
      if (seen.includes(item.id)) continue;
      if (seen.length + head.length < 3) head.push(i);
      const old = previous?.find(row => row.id === item.id);
      if (old?.version === item.version) continue;
      keep.push(i);
      if (old) edited.push(i);
    }
    const done = previous?.length ? current.some(row => row.id === previous[0].id)
      : complete || (mode !== "history" && !previous && head.length === 3);
    return { keep, head, edited, status: done ? "done" : complete ? "gap" : "more" };
  }`;

export function useQueryFixture(adapter = queryAdapter, version = "1.1.0") {
  switchConnector("welink", { version, adapter, instance: "test", config: { service: "welink", transport: "native" }, tools: ["read"] });
  return () => switchConnector("welink", undefined);
}
