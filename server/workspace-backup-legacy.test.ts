import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { removeTempDir } from "./testing/cleanup.ts";
import { stageWorkspaceBackup } from "./workspace-backup.ts";

const roots: string[] = [];
afterEach(async () => { await Promise.all(roots.splice(0).map((root) => removeTempDir(root))); });
const fixture = fileURLToPath(new URL("./testing/fixtures/legacy-workspace-backup-v1.ombbackup", import.meta.url));

describe("existing encrypted workspace backups", () => {
  it("reads a real backup produced by the previous implementation and canonicalizes its identity", async () => {
    const target = mkdtempSync(join(tmpdir(), "ai-bot-legacy-import-"));
    roots.push(target);
    writeFileSync(join(target, "keep.txt"), "existing workspace");
    const staged = await stageWorkspaceBackup(target, fixture, { password: "legacy fixture password" });
    expect(staged.summary.format).toBe("aibot.workspace-backup");
    expect(staged.summary.bots).toBe(0);
    expect(readFileSync(join(target, "keep.txt"), "utf8")).toBe("existing workspace");
  });

  it("rejects the wrong password without replacing existing data", async () => {
    const target = mkdtempSync(join(tmpdir(), "ai-bot-legacy-password-"));
    roots.push(target);
    writeFileSync(join(target, "keep.txt"), "existing workspace");
    await expect(stageWorkspaceBackup(target, fixture, { password: "wrong fixture password" })).rejects.toThrow(/password|damaged/i);
    expect(readFileSync(join(target, "keep.txt"), "utf8")).toBe("existing workspace");
  });
});
