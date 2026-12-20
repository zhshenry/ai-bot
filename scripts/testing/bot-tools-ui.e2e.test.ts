// Full-app regression through the existing disposable browser harness. No
// real provider, OAuth account, MCP package, or user data is used.
import type { ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it, onTestFailed } from "vitest";
import { resolveAgentBrowserBinary } from "../../server/browser-engine.ts";
import { waitForExit } from "../../server/testing/cleanup.ts";
import { runControlAiBot } from "../control-ai-bot.ts";
import { UI_TOOLS_DIR } from "./control-ai-bot-ui.ts";
import { spawnUi } from "./ui-process.ts";

const binary = resolveAgentBrowserBinary({ dataDir: UI_TOOLS_DIR, env: process.env });
const forced = process.env.AI_BOT_UI_E2E === "1";
const enabled = forced || Boolean(binary);
if (!enabled) console.log("skipping bot tools UI e2e: no agent-browser; set AI_BOT_UI_E2E=1 to install the pinned release");
const LAUNCH_TIMEOUT_MS = forced && !binary ? 600_000 : 180_000;

interface FixtureInfo { ui: string; url: string; dataDir: string; logPath: string }
interface SavedBot { id: string; name: string; soul?: string; mcpServers?: string[]; computer?: string; browser?: boolean; approvalMode?: string }

describe("bot setup and tools in the real renderer", () => {
  let child: ChildProcess | undefined;
  let info: FixtureInfo;
  afterAll(async () => {
    if (child?.connected) child.send("stop");
    await waitForExit(child, { graceMs: 30_000 });
  });

  (enabled ? it : it.skip)("makes bots at once and keeps MCP restrictions without listing Bot switches", async () => {
    let stdout = "";
    let stderr = "";
    child = spawnUi();
    child.stdout!.on("data", (chunk: Buffer) => { stdout += String(chunk); });
    child.stderr!.on("data", (chunk: Buffer) => { stderr += String(chunk); });
    child.on("error", (error) => { stderr += error.message; });
    await expect.poll(() => {
      if (child!.exitCode !== null || child!.signalCode !== null) return true;
      try { info = JSON.parse(stdout); return Boolean(info.ui); } catch { return false; }
    }, { timeout: LAUNCH_TIMEOUT_MS + 120_000, interval: 250 }).toBe(true);
    if (child.exitCode !== null || child.signalCode !== null) throw new Error(`UI launcher exited: ${stderr}`);
    const ui = (verb: string, ...args: string[]) => runControlAiBot(["ui", verb, "--ui", info.ui, ...args]) as Promise<Record<string, any>>;
    const evaluate = async (js: string) => (await ui("eval", "--js", js)).result;
    const click = (name: string) => ui("click", "--name", name);
    const press = (keys: string) => ui("press", "--keys", keys);
    const bots = async (): Promise<SavedBot[]> => (await fetch(`${info.url}/api/bots`).then((response) => response.json())).bots;
    const snapshot = async () => (await ui("snapshot")).snapshot as string;
    onTestFailed(async () => { console.log("Bot tools fixture:", await snapshot().catch(String)); });
    const openApps = async () => {
      if (!await evaluate("Boolean(document.querySelector('[data-mcp-servers]'))")) {
        await evaluate("document.querySelector('[data-sidebar-nav=apps]').click(); true");
        await expect.poll(() => evaluate("Boolean(document.querySelector('[data-apps-filter=mcp]'))"), { timeout: 10_000 }).toBe(true);
        await evaluate("document.querySelector('[data-apps-filter=mcp]:not([aria-pressed=true])')?.click(); true");
      }
      await expect.poll(() => evaluate("Boolean(document.querySelector('[data-mcp-servers]'))"), { timeout: 10_000 }).toBe(true);
    };
    const dialogCount = () => evaluate("document.querySelectorAll('[role=dialog]').length");
    const original = await bots();

    // Hold creation in this disposable browser: New bot again while the first
    // is in flight must not make a second bot, and no dialog opens either time.
    await evaluate(`(() => {
      const fetch = window.fetch.bind(window);
      window.botCreateRequests = 0;
      window.fetch = (input, init) => {
        if (String(input) === '/api/bots' && init?.method === 'POST') {
          window.botCreateRequests++;
          return new Promise(resolve => {
            window.releaseBotCreation = () => { window.fetch = fetch; resolve(fetch(input, init)); };
          });
        }
        return fetch(input, init);
      };
      return true;
    })()`);
    await press("Control+n");
    await expect.poll(() => evaluate("window.botCreateRequests"), { timeout: 10_000 }).toBe(1);
    await press("Control+n");
    expect(await dialogCount()).toBe(0);
    await evaluate("window.releaseBotCreation(); true");
    await expect.poll(async () => (await bots()).length, { timeout: 10_000 }).toBe(original.length + 1);
    expect(await evaluate("window.botCreateRequests")).toBe(1);
    const created = (await bots()).filter((bot) => !original.some((old) => old.id === bot.id));
    expect(created).toHaveLength(1);
    expect(original.map((bot) => bot.name)).not.toContain(created[0].name);
    expect(created[0].computer).toBe(original[0].computer);
    expect(created[0].browser).toBe(original[0].browser);
    expect(created[0].approvalMode).toBe("ask");
    // Its chat is open, ready for the first message.
    await expect.poll(() => evaluate("document.activeElement?.getAttribute('aria-label')"), { timeout: 10_000 }).toBe(`Message ${created[0].name}`);
    expect(await dialogCount()).toBe(0);

    // Give the selected disposable bot real usage so its header shortcut
    // exercises the same external open action as the shipped chat header.
    const allowed = await fetch(`${info.url}/api/bots/${created[0].id}`, {
      method: "PATCH", headers: { origin: info.url, "content-type": "application/json" }, body: JSON.stringify({ approvalMode: "full" }),
    });
    expect(allowed.status).toBe(200);
    await runControlAiBot(["send", "--bot", created[0].id, "--text", "Reply briefly for the sidebar test.", "--url", info.url]);
    expect((await runControlAiBot(["wait", "--bot", created[0].id, "--timeout", "20", "--url", info.url]) as { status: string }).status).toBe("settled");
    await openApps();
    expect(await evaluate("Boolean(document.querySelector('[data-simple-mcp]'))")).toBe(false);
    // Add the server where every app is added, from the panel's Connect another app.
    await openApps();
    // The registry loads on mount; Add MCP server is disabled until it finishes.
    await expect.poll(() => evaluate("[...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Add MCP server')?.disabled"), { timeout: 10_000 }).toBe(false);
    await click("Add MCP server");
    await expect.poll(() => evaluate("Boolean(document.querySelector('textarea[aria-label=\"Server link or setup command\"]'))"), { timeout: 10_000 }).toBe(true);
    const pasted = await ui("snapshot", "--interactive");
    const textarea = Object.entries(pasted.refs as Record<string, { role: string; name: string }>)
      .find(([, entry]) => entry.role === "textbox" && entry.name === "Server link or setup command");
    expect(textarea).toBeDefined();
    await ui("type", "--ref", `@${textarea![0]}`, "--text", JSON.stringify({ mcpServers: {
      fixture: { command: process.execPath, args: ["-e", "process.exit(0)"] },
    } }));
    // The composer's Add shares the name: press the one beside the pasted setup.
    await evaluate(`(() => {
      for (let box = document.querySelector('textarea[aria-label="Server link or setup command"]'); box; box = box.parentElement) {
        const add = [...box.querySelectorAll('button')].find((button) => button.textContent.trim() === 'Add');
        if (add) { add.click(); return true; }
      }
      return false;
    })()`);
    const registry = async () => (await fetch(`${info.url}/api/mcp/servers`).then((response) => response.json())).servers;
    // It exits before answering, so it is saved but stays off, with the reason on its row.
    await expect.poll(registry, { timeout: 10_000 }).toMatchObject([{ name: "fixture", enabled: false }]);
    await expect.poll(() => evaluate("document.body.textContent.includes(\"Saved, but off: the test failed.\")"), { timeout: 20_000 }).toBe(true);
    await expect.poll(snapshot, { timeout: 10_000 }).toContain("Turn fixture on");
    await click("Turn fixture on");
    await expect.poll(registry, { timeout: 10_000 }).toMatchObject([{ name: "fixture", enabled: true }]);
    const repaired = await fetch(`${info.url}/api/mcp/servers/fixture`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({
      command: process.execPath, args: ["--experimental-strip-types", fileURLToPath(new URL("../../server/testing/fake-stdio-app-server.ts", import.meta.url))], enabled: true,
    }) });
    expect(repaired.status).toBe(200);
    const checked = await fetch(`${info.url}/api/mcp/servers/fixture/test`, { method: "POST" }).then(response => response.json());
    expect(checked).toMatchObject({ ok: true });
    await click("Refresh connection status");
    const checkEnabledServer = async () => {
      await expect.poll(() => evaluate('document.querySelector("[data-mcp-state]")?.dataset.mcpState'), { timeout: 10_000 }).toBe("connected");
      await evaluate('document.querySelector("[data-mcp-state]:not([open]) > summary")?.click(); true');
      await expect.poll(snapshot, { timeout: 10_000 }).toContain("Turn fixture off");
    };
    await press("Escape");
    const restricted = await fetch(`${info.url}/api/bots/${created[0].id}`, {
      method: "PATCH", headers: { "content-type": "application/json", origin: info.url }, body: JSON.stringify({ mcpServers: [] }),
    });
    expect(restricted.ok).toBe(true);
    await openApps();
    await checkEnabledServer();
    expect(await evaluate("Boolean(document.querySelector('[data-app-bot-access]'))")).toBe(false);
    expect(await snapshot()).not.toContain(`${created[0].name} can use fixture`);
    await press("Escape");
    await openApps();
    await checkEnabledServer();
    expect((await bots()).find(bot => bot.id === created[0].id)?.mcpServers).toEqual([]);

    // New bot from above settings puts the new bot's chat in front: no
    // modal is left behind to hold the focus.
    const beforeShortcut = await bots();
    await press("Control+n");
    await expect.poll(async () => (await bots()).length, { timeout: 10_000 }).toBe(beforeShortcut.length + 1);
    await expect.poll(dialogCount, { timeout: 10_000 }).toBe(0);

    const logs = await ui("console");
    expect((logs.messages as Array<{ type: string; text: string }>).filter((entry) => entry.type === "error")).toEqual([]);
    if (child?.connected) child.send("stop");
    await waitForExit(child, { graceMs: 30_000 });
    expect(child.exitCode).toBe(0);
    expect(existsSync(info.dataDir), stderr).toBe(false);
    expect(existsSync(info.logPath)).toBe(true);
  }, LAUNCH_TIMEOUT_MS + 300_000);
});
