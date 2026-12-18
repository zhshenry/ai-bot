import { expect, it } from "vitest";
import { memoryDocument } from "./memory-document";

const doc = (text: string, seed = false) => memoryDocument({ path: "MEMORY.md", text, exists: true, hash: "h", seed });
const first = '- 2026-12-01 · from chat "Plan" · Weekly · until 2030-01-01';
const second = "- 2026-12-02 · from group · Monthly · confirmed 2026-12-05";

it("keeps sources attached across reordering, removing, inserting and correcting notes", () => {
  const note = doc(first + "\n" + second);
  expect(note.restore("- Monthly\n- Weekly")).toBe(second + "\n" + first);
  expect(note.restore("- Weekly")).toBe(first);
  expect(note.restore("## Plans\n- Daily\n- Monthly")).toBe("## Plans\n" + first.replace("Weekly", "Daily") + "\n" + second);
  expect(note.restore("- Daily\n- Quarterly\n- Monthly")).toBe(first.replace("Weekly", "Daily") + "\n- Quarterly\n" + second);
});

it("round trips front matter, line endings, hidden history and fenced examples", () => {
  const header = "\uFEFF---\r\naliases: [计划]\r\n---\r\n";
  const text = header + [first, "- 2026-12-02 · ~~Old~~ · superseded 2026-12-03", "  detail", second, "~~~", first, "~~~", ""].join("\r\n");
  const note = doc(text);
  expect(note.text).toBe(["- Weekly", "- Monthly", "~~~", first, "~~~", ""].join("\n"));
  expect(note.records.size).toBe(2);
  expect(note.restore(note.text)).toBe(text);
});

it("treats only the server-confirmed starter as empty", () => {
  expect(doc("starter", true).text).toBe("");
  expect(doc("starter", true).restore("new")).toBe("new");
  expect(doc("starter").text).toBe("starter");
});
