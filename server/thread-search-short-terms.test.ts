import { describe, expect, it } from "vitest";

import { reachThreads } from "./conversation-history.ts";

function fixture(titles: string[], notes: string[] = []) {
  const threads = titles.map((title, index) => ({ threadId: `matter-${index}`, title }));
  return (query?: string) => reachThreads({ current: "here", threads, query, messages: (id) => [{ role: "user", kind: "text", text: notes[threads.findIndex(thread => thread.threadId === id)] ?? "" }] });
}

describe("short terms in conversation search", () => {
  it("uses a single digit to distinguish otherwise identical matter names", () => {
    const search = fixture(["Contract 7", "Contract 8"]);
    expect(search("Contract 7")).toMatchObject({ total: 1, threads: [{ threadId: "matter-0" }] });
    expect(search("Contract 9")).toEqual({ total: 0, threads: [] });
  });

  it("matches a single-character surname without returning every conversation", () => {
    const search = fixture(["李先生的租约", "张先生的租约"]);
    expect(search("李")).toMatchObject({ total: 1, threads: [{ threadId: "matter-0" }] });
    expect(search("王")).toEqual({ total: 0, threads: [] });
  });

  it("does not match a one-digit matter number inside a timestamp or a longer number", () => {
    const search = fixture(["Contract 7", "Contract 8"], ["Recorded at 19:45; reference 1099; id 0e9a0000-0000-4000-8000-000000000000", "Recorded at 19:46; reference 2099"]);
    expect(search("Contract 9")).toEqual({ total: 0, threads: [] });
    expect(search("Contract 7")).toMatchObject({ total: 1, threads: [{ threadId: "matter-0" }] });
  });

  it("applies every term when the identifying number occurs only in messages", () => {
    const search = fixture(["Acme NDA", "Other NDA"], ["Agreed clause 7", "Agreed clause 8"]);
    expect(search("clause 7")).toMatchObject({ total: 1, threads: [{ threadId: "matter-0" }] });
  });

  it("retains the unfiltered listing for an omitted or blank query", () => {
    const search = fixture(["Contract A", "Contract B"]);
    expect(search()).toMatchObject({ total: 2 });
    expect(search(" ")).toMatchObject({ total: 2 });
  });
});
