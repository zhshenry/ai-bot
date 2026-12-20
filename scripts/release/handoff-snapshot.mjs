import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmdirSync, symlinkSync, unlinkSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, resolve } from "node:path";
import { git, inside, snapshot } from "./runner-io.mjs";
import { withCapacity } from "./handoff-queue.mjs";

export async function withSnapshot(root, files, verify) {
  const head = await git(root, ["rev-parse", "HEAD"]);
  if (await git(root, ["diff", "--name-only", head, "--", "pnpm-lock.yaml", "pnpm-workspace.yaml", ".npmrc"])) {
    throw new Error("Verify dependency changes in a separate checkout with its own frozen install.");
  }
  const original = await snapshot(root, files);
  const parent = resolve(process.env.CODEX_HOME || resolve(homedir(), ".codex"), "worktrees");
  mkdirSync(parent, {recursive: true});
  const temp = mkdtempSync(resolve(parent, "handoff-"));
  const target = resolve(temp, basename(root));
  if (dirname(target) !== temp || dirname(temp) !== parent) throw new Error("Unexpected verification path.");
  let added = false;
  try {
    await withCapacity(root, "prepare", async () => {
      await git(root, ["worktree", "add", "--detach", target, head]);
      added = true;
      for (const file of files) {
        if (file === "node_modules" || file.startsWith("node_modules/") || file.startsWith(".aibot-scratch/")) throw new Error("Only source inputs can enter a snapshot.");
        const from = inside(root, file), to = inside(target, file);
        if (existsSync(from)) {
          mkdirSync(dirname(to), {recursive: true});
          copyFileSync(from, to);
        } else if (existsSync(to)) unlinkSync(to);
      }
      if (JSON.stringify(original) !== JSON.stringify(await snapshot(target, files))) throw new Error("Inputs changed while preparing the snapshot.");
    });
    const modules = resolve(target, "node_modules");
    symlinkSync(resolve(root, "node_modules"), modules, process.platform === "win32" ? "junction" : "dir");
    try {
      console.log("Verification snapshot: " + target);
      return await verify(target);
    } finally { unlinkSync(modules); }
  } finally {
    if (added) await git(root, ["worktree", "remove", "--force", target]);
    rmdirSync(temp);
  }
}
