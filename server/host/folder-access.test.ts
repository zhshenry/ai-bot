import { mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import type { OptionCardData } from "../../shared/wire.ts";
import type { Store } from "../store.ts";
import { createFolderAccess } from "./folder-access.ts";
import { shortFixturePath } from "../testing/short-fixture-path.ts";

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });
function fixture() {
  const temporary = mkdtempSync(join(tmpdir(), "ai-bot-folder-cards-")); dirs.push(temporary);
  const root = shortFixturePath(temporary);
  const folder = join(root, "reports"), other = join(root, "other"); mkdirSync(folder); mkdirSync(other);
  const messages: Array<{ id: string; card?: OptionCardData }> = [];
  const answer = vi.fn(() => true);
  const store = { bot: (id: string) => id === "alice" ? { id, name: "Alice", color: "blue" } : null,
    messagesFor: () => messages,
    appendMessage: (_thread: string, value: { card: OptionCardData }) => { const line = { ...value, id: String(messages.length) }; messages.push(line); return line; },
    patchMessage: (_thread: string, id: string, patch: { card: OptionCardData }) => Object.assign(messages.find(line => line.id === id)!, patch),
  } as unknown as Store;
  const host = createFolderAccess({ dataDir: join(root, "data"), home: join(root, "home"), store, answer });
  return { root, folder, other, host, messages, answer };
}
it("shows a card without granting access and requires an eligible human confirmation", async () => {
  const test = fixture();
  const request = await test.host.propose("alice", "thread", { path: test.folder, reason: "Read the sales report" }, () => {});
  expect(test.host.permissions.list("alice")).toEqual([]);
  expect(test.messages[0].card?.folderAccess?.access).toBe("read");
  const shown = test.messages[0].card!.folderAccess!.path!;
  expect(shown).toBe(realpathSync.native(test.folder));
  await expect(test.host.respond("alice", "thread", request.requestId!, "allow", test.folder, () => false)).rejects.toMatchObject({ status: 403 });
  await expect(test.host.respond("bob", "thread", request.requestId!, "allow", test.folder, () => true)).rejects.toMatchObject({ status: 404 });
  await expect(test.host.respond("alice", "thread", request.requestId!, "allow", test.other, () => true)).rejects.toMatchObject({ status: 409 });
  await expect(test.host.respond("alice", "thread", request.requestId!, "allow", undefined, () => true)).rejects.toMatchObject({ status: 409 });
  await test.host.respond("alice", "thread", request.requestId!, "allow", shown, () => true);
  expect(test.host.permissions.list("alice")).toMatchObject([{ path: shown, access: "read" }]);
  expect(test.answer).toHaveBeenCalledOnce();
});
it("checks a chosen folder before confirmation, and replays never recreate a revoked grant", async () => {
  const test = fixture(), request = await test.host.propose("alice", "thread", {}, () => {});
  expect(test.messages[0].card?.folderAccess?.path).toBeUndefined();
  await expect(test.host.respond("alice", "thread", request.requestId!, "allow", test.folder, () => true)).rejects.toMatchObject({ status: 409 });
  const chosen = await test.host.respond("alice", "thread", request.requestId!, "choose", test.folder, () => true);
  expect(chosen.path).toBe(realpathSync.native(test.folder)); expect(test.host.permissions.list("alice")).toEqual([]);
  await test.host.respond("alice", "thread", request.requestId!, "allow", chosen.path, () => true);
  const [grant] = test.host.permissions.list("alice"); test.host.permissions.revoke("alice", grant!.id);
  await test.host.respond("alice", "thread", request.requestId!, "allow", chosen.path, () => true);
  expect(test.host.permissions.list("alice")).toEqual([]); expect(test.answer).toHaveBeenCalledOnce();
});
it("rechecks the directory identity and active card before keeping a grant", async () => {
  const test = fixture(), request = await test.host.propose("alice", "thread", { path: test.folder, access: "write" }, () => {});
  const shown = test.messages[0].card!.folderAccess!.path!;
  renameSync(test.folder, `${test.folder}-old`); mkdirSync(test.folder);
  await expect(test.host.respond("alice", "thread", request.requestId!, "allow", shown, () => true)).rejects.toMatchObject({ status: 409, message: "The folder changed. Request access again." });
  expect(test.host.permissions.list("alice")).toEqual([]);
  test.messages[0].card!.stopped = true;
  await expect(test.host.respond("alice", "thread", request.requestId!, "allow", shown, () => true)).rejects.toMatchObject({ status: 409 });
});
it("deduplicates requests, declines without a grant, and checks a turn that ended before the card was created", async () => {
  const test = fixture(), request = await test.host.propose("alice", "thread", { path: test.folder }, () => {});
  expect((await test.host.propose("alice", "thread", { path: test.folder }, () => {})).requestId).toBe(request.requestId);
  expect(test.messages).toHaveLength(1);
  await test.host.respond("alice", "thread", request.requestId!, "deny", undefined, () => true);
  expect(test.host.permissions.list("alice")).toEqual([]); expect(test.answer).toHaveBeenCalledOnce();
  await expect(test.host.propose("alice", "thread", { path: test.other }, () => { throw new Error("turn ended"); })).rejects.toThrow("turn ended");
  expect(test.messages).toHaveLength(1);
});
it("reuses an existing read grant while still asking separately for write access", async () => {
  const test = fixture();
  await test.host.permissions.grant("alice", test.folder, "read");
  expect(await test.host.propose("alice", "thread", { path: test.folder }, () => {})).toMatchObject({ alreadyApproved: true });
  expect(test.messages).toHaveLength(0);
  await test.host.propose("alice", "thread", { path: test.folder, access: "write" }, () => {});
  expect(test.messages).toHaveLength(1); expect(test.messages[0].card?.folderAccess?.access).toBe("write");
  expect(test.host.permissions.list("alice")[0]?.access).toBe("read");
});
