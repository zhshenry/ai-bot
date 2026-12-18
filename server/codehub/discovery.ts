import { lstat, readFile } from "node:fs/promises";
import { join } from "node:path";
import { isCodeHubSite, type CodeHubCandidate } from "../../shared/codehub.ts";
import type { FolderAccessStore } from "../folder-access.ts";

export async function discoverSites(home: string, bots: string[], folders?: Pick<FolderAccessStore, "list" | "assert">) {
  const found = new Map<string, CodeHubCandidate>();
  async function scan(root: string, parts: string[], bot?: string) {
    if (/^[\\/]{2}/.test(root)) return;
    let path = root;
    try {
      if (bot) await folders!.assert(bot, join(root, ...parts), false);
      for (const part of parts) {
        path = join(path, part);
        if ((await lstat(path)).isSymbolicLink()) return;
      }
      const file = await lstat(path);
      if (!file.isFile() || file.size > 512 * 1024) return;
      let remote = false;
      for (const line of (await readFile(path, "utf8")).split(/\r?\n/)) {
        if (bot && /^\s*\[/.test(line)) remote = /^\s*\[remote\s+"/i.test(line);
        const host = bot
          ? remote && /^\s*url\s*=\s*"?(?:https:\/\/|(?:ssh:\/\/)?git@)([a-z0-9.-]+)(?=\/|:)/i.exec(line)?.[1]
          : /^\s*(?:-\s*)?(?:(?:host|hostname|url|server|base_url)\s*:\s*)?["']?(?:https:\/\/)?([a-z0-9.-]+)(?=\/|["']?\s*(?::|$))/i.exec(line)?.[1];
        if (!host) continue;
        const site = host.toLowerCase();
        if (isCodeHubSite(site) && !found.has(site)) found.set(site, { site, source: bot ? "git" : "cli" });
      }
    } catch { return; }
  }
  await scan(home, [".config", "codehub-cli", "config.yml"]);
  if (folders) {
    const roots = new Set<string>();
    for (const bot of bots) {
      for (const { path } of folders.list(bot)) {
        if (roots.has(path)) continue;
        roots.add(path);
        await scan(path, [".git", "config"], bot);
        if (roots.size >= 100) return [...found.values()];
      }
    }
  }
  return [...found.values()];
}
