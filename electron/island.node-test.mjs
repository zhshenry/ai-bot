import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { IslandStore } from "./island-store.mjs";
import { islandAssistantBounds, islandBounds, islandSenderAllowed, installDesktopIsland } from "./desktop-island.mjs";

function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), "ai-bot-island-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return { directory, store: new IslandStore(directory, () => 1234) };
}
test("file references survive restart, deduplicate and can be removed without deleting the original", t => {
  const { directory, store } = fixture(t), original = join(directory, "report.txt");
  writeFileSync(original, "synthetic fixture");
  store.addFiles([original, original]);
  assert.equal(store.read().files.length, 1);
  const restarted = new IslandStore(directory);
  assert.equal(restarted.read().files[0].path, original);
  restarted.removeFiles(restarted.read().files[0].id);
  assert.equal(readFileSync(original, "utf8"), "synthetic fixture");
  assert.equal(new IslandStore(directory).read().files.length, 0);
});
test("missing file references can be relocated; relative paths and invalid patches do not overwrite state", t => {
  const { directory, store } = fixture(t), original = join(directory, "old.txt"), replacement = join(directory, "new.txt");
  writeFileSync(original, "fixture"); writeFileSync(replacement, "replacement");
  store.addFiles([original]); const id = store.read().files[0].id;
  rmSync(original); assert.equal(store.read().files[0].missing, true);
  store.relocate(id, replacement); assert.equal(store.read().files[0].missing, false);
  assert.throws(() => store.addFiles(["relative.txt"]));
  assert.throws(() => store.patch({ enabled: "yes" }));
  assert.throws(() => store.patch({ arbitrary: true }));
  assert.equal(new IslandStore(directory).read().files[0].path, replacement);
});
test("notes and unsaved drafts persist, edits preserve IDs, deleting clears an associated draft", t => {
  const { directory, store } = fixture(t);
  store.draft({ text: "unfinished", noteId: null });
  assert.equal(new IslandStore(directory).read().draft.text, "unfinished");
  store.saveNote("first"); const id = store.read().notes[0].id;
  store.draft({ text: "changed", noteId: id });
  store.saveNote("changed", id);
  assert.equal(new IslandStore(directory).read().notes[0].text, "changed");
  assert.equal(store.read().notes[0].id, id);
  assert.throws(() => store.saveNote("x".repeat(20_001)));
  assert.throws(() => store.saveNote("   "));
  assert.throws(() => store.draft({ text: "unrelated", noteId: "missing" }));
  store.draft({ text: "changed again", noteId: id }); store.removeNote(id);
  assert.deepEqual(new IslandStore(directory).read().draft, { text: "", noteId: null });
});
test("a corrupted shelf is preserved and cannot be silently replaced by an action", t => {
  const { directory } = fixture(t), path = join(directory, "desktop-island.json");
  writeFileSync(path, "{corrupt"); const store = new IslandStore(directory);
  assert.equal(store.read().error, "island.storageError");
  assert.throws(() => store.patch({ enabled: true }));
  assert.equal(readFileSync(path, "utf8"), "{corrupt");
  assert.equal(existsSync(path + ".tmp"), false);
});
test("dock geometry remains inside small, secondary and negative-coordinate work areas", () => {
  for (const area of [{ x: 0, y: 0, width: 320, height: 240 }, { x: -1920, y: 40, width: 1920, height: 1000 }]) for (const dock of ["top", "left", "right"]) for (const expanded of [true, false]) {
    const value = islandBounds(area, dock, expanded);
    assert.ok(value.x >= area.x && value.y >= area.y);
    assert.ok(value.x + value.width <= area.x + area.width && value.y + value.height <= area.y + area.height);
    if (dock === "top") assert.equal(value.y, area.y);
    if (dock === "left") assert.equal(value.x, area.x);
    if (dock === "right") assert.equal(value.x + value.width, area.x + area.width);
  }
});
test("local IPC requires an owned, live window's main frame at the exact origin", () => {
  const mainFrame = { url: "http://127.0.0.1:19999/?window=island" }, sender = { mainFrame };
  const window = { isDestroyed: () => false, webContents: sender }, event = { sender, senderFrame: mainFrame };
  assert.equal(islandSenderAllowed(event, [window], "http://127.0.0.1:19999"), true);
  assert.equal(islandSenderAllowed({ ...event, senderFrame: { ...mainFrame } }, [window], "http://127.0.0.1:19999"), false);
  assert.equal(islandSenderAllowed(event, [], "http://127.0.0.1:19999"), false);
  assert.equal(islandSenderAllowed(event, [window], "http://127.0.0.1:19998"), false);
  assert.equal(islandSenderAllowed({ sender }, [window], "http://127.0.0.1:19999"), false);
});
test("island registration does not request feedback or create any notification subscription", () => {
  const handlers = new Map();
  installDesktopIsland({ ipcMain: { handle: (name, handler) => handlers.set(name, handler) } });
  assert.ok(handlers.has("island:chat")); assert.ok(handlers.has("island:note-save"));
  assert.ok([...handlers.keys()].every(name => name.startsWith("island:")));
});
test("display preferences migrate without replacing an existing shelf or its draft", t => {
  const { directory, store } = fixture(t);
  store.saveNote("Earlier note"); const note = store.read().notes[0];
  store.draft({ text: "New wording", noteId: note.id });
  const path = join(directory, "desktop-island.json"), data = JSON.parse(readFileSync(path, "utf8"));
  data.settings = { enabled: true, pinned: true, dock: "right", displayId: null, topOffset: 18 };
  writeFileSync(path, JSON.stringify(data));
  const next = new IslandStore(directory);
  assert.deepEqual(next.settings, { enabled: true, pinned: true, dock: "right", displayId: null, hoverPreview: true, reducedMotion: false, hideFullscreen: true, clearFilesOnExit: false });
  assert.deepEqual(next.read().notes, [note]);
  assert.deepEqual(next.read().draft, { text: "New wording", noteId: note.id });
  assert.throws(() => next.patch({ topOffset: 36 }), /island.invalidSettings/);
  next.patch({ hoverPreview: false });
  assert.equal(new IslandStore(directory).settings.hoverPreview, false);
  assert.equal(Object.hasOwn(JSON.parse(readFileSync(path, "utf8")).settings, "topOffset"), false);
});
test("the assistant opens towards the desktop interior at each screen edge", () => {
  const area = { x: -1920, y: 40, width: 1920, height: 1040 };
  for (const dock of ["top", "left", "right"]) {
    const anchor = islandBounds(area, dock, false);
    const popup = islandAssistantBounds(anchor, area, dock);
    assert.equal(popup.width, 400); assert.equal(popup.height, 610);
    if (dock === "top") assert.equal(popup.y, anchor.y + anchor.height + 12);
    if (dock === "left") assert.equal(popup.x, anchor.x + anchor.width + 12);
    if (dock === "right") assert.equal(popup.x + popup.width, anchor.x - 12);
    assert.ok(popup.x >= area.x && popup.y >= area.y && popup.x + popup.width <= area.x + area.width && popup.y + popup.height <= area.y + area.height);
  }
});
