import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { legacyWorkspaceHistory } from "./legacy-workspace-history.ts";

it("keeps guest and shared histories isolated without changing their saved permissions", () => {
  const dir = mkdtempSync(join(tmpdir(), "aibot-historical-access-"));
  try {
    const owner = `p_${createHash("sha256").update("cloud-owner:machine-1").digest("base64url").slice(0, 22)}`;
    const records = {
      "cloud-owner.json": { machineId: "machine-1", adoptedKeys: ["adopted", "revoked"], provenKeys: ["proven"], revokedKeys: ["revoked"] },
      "thread-starters.json": { owner, guest: "guest-person", adopted: "adopted", revoked: "revoked", proven: "proven" },
      "conversation-shares.json": { shared: { owner, with: "team" } },
      "lending-routines.json": { writers: { guestRoutine: "guest-person", ownerRoutine: owner }, routines: {} },
    };
    for (const [file, record] of Object.entries(records)) writeFileSync(join(dir, file), JSON.stringify(record));
    const history = legacyWorkspaceHistory(dir);
    for (const id of ["guest", "shared", "revoked"]) expect(history.thread(id), id).toBe(true);
    for (const id of ["owner", "adopted", "proven", "new-local-thread"]) expect(history.thread(id), id).toBe(false);
    expect(history.routine("guestRoutine")).toBe(true);
    expect(history.routine("ownerRoutine")).toBe(false);
    for (const [file, record] of Object.entries(records)) expect(readFileSync(join(dir, file), "utf8")).toBe(JSON.stringify(record));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

it("does not grant access when a historical permission file cannot be read", () => {
  const dir = mkdtempSync(join(tmpdir(), "aibot-historical-unreadable-"));
  try {
    writeFileSync(join(dir, "thread-starters.json"), "{broken");
    expect(() => legacyWorkspaceHistory(dir)).toThrow();
    expect(readFileSync(join(dir, "thread-starters.json"), "utf8")).toBe("{broken");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

it("refuses a directory substituted for a historical permission file", () => {
  const dir = mkdtempSync(join(tmpdir(), "aibot-historical-not-file-"));
  try {
    mkdirSync(join(dir, "thread-starters.json"));
    expect(() => legacyWorkspaceHistory(dir)).toThrow(/historical workspace permissions/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
