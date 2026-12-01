import { mkdtempSync, mkdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative } from "node:path";
import { createServer, normalizePath, type ViteDevServer } from "vite";
import { expect, it, vi } from "vitest";
import config from "../vite.config";

it("ignores temporary Electron profiles while source changes and HTTP serving keep working", async () => {
  const directory = mkdtempSync(join(tmpdir(), "ai-bot-watch-"));
  const target = realpathSync.native(directory), within = relative(realpathSync.native(tmpdir()), target);
  if (!within || within.startsWith("..") || isAbsolute(within) || !within.startsWith("ai-bot-watch-")) throw new Error("Unexpected watcher fixture path");
  const root = join(target, "project"), secret = join(target, "private.txt");
  const source = join(root, "src", "probe.js");
  const journal = join(root, ".aibot-scratch", "ono-network-qa-fixture", "profile", "Network", "Cookies-journal");
  mkdirSync(join(root, "src"), { recursive: true });
  mkdirSync(join(root, ".aibot-scratch", "ono-network-qa-fixture", "profile", "Network"), { recursive: true });
  writeFileSync(join(root, "index.html"), "<main>AI Bot watcher fixture</main>");
  writeFileSync(secret, "Private watcher fixture");
  writeFileSync(source, "export const value = 1;");
  writeFileSync(journal, "initial");
  let server: ViteDevServer | undefined;
  try {
    server = await createServer({
      configFile: false, root,
      optimizeDeps: { noDiscovery: true },
      server: { host: "127.0.0.1", port: 0, watch: config.server?.watch, fs: { strict: true, allow: [root] } },
    });
    const changes: string[] = [], errors: unknown[] = [];
    server.watcher.on("change", (path) => changes.push(normalizePath(path)));
    server.watcher.on("error", (error) => errors.push(error));
    await server.listen();
    const watcher = server.watcher;
    await vi.waitFor(() => expect(Object.keys(watcher.getWatched()).some((path) => normalizePath(path).endsWith("/src"))).toBe(true));
    expect(Object.keys(watcher.getWatched()).filter((path) => normalizePath(path).includes("/.aibot-scratch/"))).toEqual([]);
    writeFileSync(journal, "updated");
    writeFileSync(source, "export const value = 2;");
    await vi.waitFor(() => expect(changes).toContain(normalizePath(source)));
    expect(changes).not.toContain(normalizePath(journal));
    expect(errors).toEqual([]);
    const response = await fetch(server.resolvedUrls!.local[0]!);
    const html = await response.text();
    expect(response.ok, `${response.status}: ${html}`).toBe(true);
    expect(html).toContain("AI Bot watcher fixture");
    const denied = await fetch(new URL(`/@fs/${normalizePath(secret)}`, server.resolvedUrls!.local[0]!), {
      headers: { accept: "application/octet-stream" },
    });
    expect([403, 404]).toContain(denied.status);
    expect(await denied.text()).not.toContain("Private watcher fixture");
  } finally {
    await server?.close();
    rmSync(target, { recursive: true, force: true });
  }
});
