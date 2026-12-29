import { expect, it } from "vitest";
import { type SearchHit, visibleSearchHits } from "./search-hit";

it("keeps chat search and navigation free of tool snippets until explicitly enabled", () => {
  const hits = [{ kind: "activity", snippet: "private tool query" }, { kind: "text", snippet: "final result" }] as SearchHit[];
  expect(visibleSearchHits(hits, false)).toEqual([hits[1]]);
  expect(visibleSearchHits(hits, true)).toEqual(hits);
  expect(visibleSearchHits(hits, false)).toHaveLength(1);
});
