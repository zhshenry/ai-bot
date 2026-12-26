import { spawn } from "node:child_process";
import { mkdtempSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { expect, it, vi } from "vitest";
import { removeTempDir } from "../../testing/cleanup.ts";
import { openGate } from "../egress/gate.ts";
import { evaluate } from "../cdp/evaluate.ts";
import { FixtureServer } from "../cdp/testing/fixtures.ts";
import { withWebAccess } from "../cdp/fetch-coordinator.ts";
import { PaneLink } from "./link.ts";
import { PaneBackend } from "./backend.ts";

it.skipIf(process.env.AI_BOT_PANE_E2E !== "1")("blocks frame and main writes via real Electron WebContentsView and PaneBackend", async context => {
  const dir = mkdtempSync(join(tmpdir(), "managed-pane-"));
  context.onTestFinished(() => removeTempDir(dir));
  const site = await FixtureServer.start();
  context.onTestFinished(() => site.close());
  const writes: string[] = [];
  site.route("/edit", r => { writes.push(r.method!); return { body: "write" }; });
  site.page("/child", '<p>frame</p><script>fetch("/edit",{method:"POST",body:"auto"}).catch(()=>{})</script>');
  const child = site.crossSiteUrl("/child");
  const url = site.page("/home", '<iframe src="' + child + '"></iframe>');
  const gate = await openGate({ decide: async t => t.port === site.port && ["127.0.0.1", "localhost"].includes(t.host) ? null : "fixture only" });
  context.onTestFinished(() => gate.close());
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const proc = spawn(resolve("node_modules/electron/dist/electron.exe"),
    [resolve("server/browser/pane/testing/managed-web-electron.mjs"), dir],
    { env, windowsHide: true, stdio: ["ignore", "ignore", "inherit", "ipc"] });
  context.onTestFinished(async () => {
    if (proc.exitCode === null) {
      if (proc.connected) proc.send("close");
      try { await vi.waitFor(() => expect(proc.exitCode).not.toBeNull(), { timeout: 8000 }); }
      finally { if (proc.exitCode === null) proc.kill(); }
    }
  });
  const link = new PaneLink({
    on: (_, fn) => { proc.on("message", data => fn({ data })); },
    postMessage: message => { if (proc.connected) proc.send(message); },
  });
  await vi.waitFor(() => expect(link.available).toBe(true), { timeout: 20000 });
  const backend = new PaneBackend(link, dir, async () => gate.port);
  const key = "bot:one:orders:alice";
  const downloadDir = join(dir, "downloads");
  mkdirSync(downloadDir);
  await withWebAccess(key, { business: [new URL(url).origin, new URL(child).origin], reads: [url, child], valid: () => true },
    undefined, async () => {
      const opened = await backend.open({ key, fresh: true, mode: "headless", viewport: { width: 990, height: 690 }, downloadDir });
      try {
        const page = await opened.browser.waitForPage();
        await page.navigate(url);
        const post = "fetch('/edit',{method:'POST',body:'x'}).then(()=>true,()=>false)";
        expect(await page.evaluate(post, { world: "isolated" })).toBe(false);
        const frame = await vi.waitFor(async () => {
          const childFrame = page.frames.all().find(f => f.session !== page.session);
          expect(childFrame).toBeDefined();
          expect(await evaluate(page.frames, "location.href", { frameId: childFrame!.id, world: "isolated" })).toBe(child);
          return childFrame!;
        }, { timeout: 5000 });
        expect(await evaluate(page.frames, post, { frameId: frame.id, world: "isolated", awaitPromise: true })).toBe(false);
        expect(writes).toEqual([]);
      } finally { await opened.close(); }
    });
}, 60000);
