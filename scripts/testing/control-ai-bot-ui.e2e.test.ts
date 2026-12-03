// Drives the real <App/> through `control-ai-bot ui` and reads outcomes from the
// accessibility tree. Needs the pinned agent-browser binary: runs when one
// resolves (tools directory, AI_BOT_AGENT_BROWSER_PATH or PATH) or AI_BOT_UI_E2E=1
// asks for the verified download; otherwise skipped.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";

import { resolveAgentBrowserBinary } from "../../server/browser-engine.ts";
import { removeTempDir, waitForExit } from "../../server/testing/cleanup.ts";
import { runControlAiBot } from "../control-ai-bot.ts";
import { UI_TOOLS_DIR } from "./control-ai-bot-ui.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const forced = process.env.AI_BOT_UI_E2E === "1";
const binary = resolveAgentBrowserBinary({ dataDir: UI_TOOLS_DIR, env: process.env });
const enabled = forced || Boolean(binary);
if (!enabled) {
  console.log(`skipping control-ai-bot ui e2e: no agent-browser binary resolves (looked in ${UI_TOOLS_DIR}, AI_BOT_AGENT_BROWSER_PATH and PATH); set AI_BOT_UI_E2E=1 to install the pinned release`);
}
const run = enabled ? it : it.skip;
// A forced run may still have Chrome for Testing to download even when
// agent-browser is cached.
const LAUNCH_TIMEOUT_MS = forced ? 600_000 : 180_000;

// Synthetic provider outcomes exercise the UI, not the commands themselves.
const TOOL_CALLS = JSON.stringify([
  { name: "Bash", input: { command: "pnpm control:ai-bot doctor" }, ok: true },
  { name: "Bash", input: { command: "pnpm control:ai-bot ui click --name Missing" }, ok: false },
  { name: "Bash", input: { command: "pnpm control:ai-bot ui flag --set features.showToolCalls=true --dry-run" }, ok: true },
]);
const REPLY = "Fixture task completed.";
// AI_BOT_UI_EVIDENCE_DIR keeps the screenshot (CI uploads it); otherwise it is temporary.
const evidenceDir = process.env.AI_BOT_UI_EVIDENCE_DIR ? resolve(ROOT, process.env.AI_BOT_UI_EVIDENCE_DIR) : mkdtempSync(join(tmpdir(), "aibot-ui-evidence-"));
const ownsEvidenceDir = !process.env.AI_BOT_UI_EVIDENCE_DIR;

interface Launched {
  child: ReturnType<typeof spawn>;
  info: { ui: string; url: string; previewUrl: string; botId: string; dataDir: string; logPath: string };
  stderr: () => string;
}

function launch(args: string[]): Promise<Launched> {
  return new Promise((done, fail) => {
    // Own process group: a timeout must also take down whatever it is running.
    const launcher = new URL("./control-ai-bot-ui.ts", import.meta.url).href;
    const bootstrap = `import { launchUi } from ${JSON.stringify(launcher)};
      process.on('message', message => { if (message === 'stop') process.emit('SIGINT'); });
      try { await launchUi(${JSON.stringify(args)}); } finally { process.disconnect(); }`;
    const child = spawn(process.execPath, ["--experimental-strip-types", "--input-type=module", "-e", bootstrap], {
      cwd: ROOT, env: process.env, stdio: ["ignore", "pipe", "pipe", "ipc"], detached: process.platform !== "win32",
    });
    const killGroup = (signal: NodeJS.Signals) => {
      if (child.pid && process.platform !== "win32") {
        try { process.kill(-child.pid, signal); return; } catch { /* group already gone */ }
      }
      child.kill(signal);
    };
    let stdout = "";
    let stderr = "";
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      killGroup("SIGINT");
      setTimeout(() => killGroup("SIGKILL"), 10_000).unref();
      fail(new Error(`ui launch printed no handle within ${LAUNCH_TIMEOUT_MS}ms\nstderr:\n${stderr}`));
    }, LAUNCH_TIMEOUT_MS);
    child.stderr!.on("data", (chunk: Buffer) => { stderr += String(chunk); });
    child.stdout!.on("data", (chunk: Buffer) => {
      stdout += String(chunk);
      if (settled) return;
      // A tool printing on stdout before the handle still parses from the
      // first line that starts the object.
      const start = stdout.startsWith("{") ? 0 : stdout.indexOf("\n{") + 1;
      if (start <= 0 && !stdout.startsWith("{")) return;
      try {
        const info = JSON.parse(stdout.slice(start));
        settled = true;
        clearTimeout(timer);
        done({ child, info, stderr: () => stderr });
      } catch {
      }
    });
    child.once("close", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fail(new Error(`ui launch exited ${code} before printing a handle\nstdout:\n${stdout}\nstderr:\n${stderr}`));
    });
  });
}

const ui = (verb: string, handle: string, ...args: string[]) =>
  runControlAiBot(["ui", verb, "--ui", handle, ...args]) as Promise<Record<string, any>>;

/** Interactive refs by accessible name, from a snapshot's `refs` table. */
const refsNamed = (snapshot: Record<string, any>, name: string, role?: string) =>
  Object.entries(snapshot.refs as Record<string, { name: string; role: string }>)
    .filter(([, element]) => element.name === name && (!role || element.role === role))
    .map(([id]) => `@${id}`);

describe("control-ai-bot ui drives the real renderer", () => {
  let launched: Launched | undefined;

  afterEach(async () => {
    if (launched && launched.child.exitCode === null && launched.child.signalCode === null) {
      const snapshot = await ui("snapshot", launched.info.ui).catch(() => null);
      mkdirSync(evidenceDir, { recursive: true });
      writeFileSync(join(evidenceDir, "last-ui-state.json"), JSON.stringify(snapshot, null, 2));
      launched.child.send("stop");
      await waitForExit(launched.child, { graceMs: 30_000 });
    }
    launched = undefined;
  });

  afterAll(async () => {
    if (ownsEvidenceDir) await removeTempDir(evidenceDir);
  });

  run("shows the matched text inside a searched message", async () => {
    launched = await launch([]);
    const { info } = launched;
    await ui("type", info.ui, "--name", "Message Pepper", "--text", "Find the striped zebra");
    await ui("press", info.ui, "--keys", "Enter");
    await ui("wait-settle", info.ui, "--timeout", "60");
    await ui("press", info.ui, "--keys", "Control+f");
    await ui("type", info.ui, "--name", "Find in this conversation", "--text", "zebra");
    const highlighted = async () => (await ui("eval", info.ui, "--js", "[...CSS.highlights.get('search-result-text') ?? []][0]?.toString() ?? null")).result;
    await expect.poll(async () => (await ui("snapshot", info.ui)).snapshot, { timeout: 10_000 }).toContain("1 of 1");
    expect((await ui("snapshot", info.ui)).snapshot).not.toContain("Show less");
    mkdirSync(evidenceDir, { recursive: true });
    await ui("screenshot", info.ui, "--out", join(evidenceDir, "search-result.png"));
    await expect.poll(async () => (await ui("eval", info.ui, "--js", "(() => { const row = [...document.querySelectorAll('[data-mid]')].find(el => el.textContent.includes('Find the striped zebra')); const bubble = row?.querySelector('[data-chat-bubble]'); return !!bubble && row.querySelector('.ring-2') === bubble && bubble.getBoundingClientRect().width < row.lastElementChild.getBoundingClientRect().width; })()")).result, { timeout: 10_000 }).toBe(true);
    await expect.poll(highlighted, { timeout: 10_000 }).toBe("zebra");
    await ui("type", info.ui, "--name", "Message Pepper", "--text", `${"hay ".repeat(160)}saffron`);
    await ui("press", info.ui, "--keys", "Enter");
    await ui("wait-settle", info.ui, "--timeout", "60");
    await ui("click", info.ui, "--name", "Find in this conversation");
    await ui("eval", info.ui, "--js", "document.querySelector('input[aria-label=\"Find in this conversation\"]').select(); true");
    await ui("press", info.ui, "--keys", "Backspace");
    await ui("type", info.ui, "--name", "Find in this conversation", "--text", "saffron");
    await expect.poll(highlighted, { timeout: 10_000 }).toBe("saffron");
    expect((await ui("eval", info.ui, "--js", "[...document.querySelectorAll('.chat-text')].find(el => el.textContent.includes('saffron'))?.classList.contains('max-h-40')")).result).toBe(false);
    await expect.poll(async () => (await ui("eval", info.ui, "--js", "(() => { const range = [...CSS.highlights.get('search-result-text')][0]; const bounds = range.startContainer.parentElement.closest('.overflow-y-auto').getBoundingClientRect(); const match = range.getBoundingClientRect(); return match.top >= bounds.top && match.bottom <= bounds.bottom; })()")).result).toBe(true);
    await ui("click", info.ui, "--name", "Find in this conversation");
    await ui("eval", info.ui, "--js", "document.querySelector('input[aria-label=\"Find in this conversation\"]').select(); true");
    await ui("press", info.ui, "--keys", "Backspace");
    await ui("type", info.ui, "--name", "Find in this conversation", "--text", "task completed");
    await expect.poll(highlighted, { timeout: 10_000 }).toBe("task completed");
    await ui("press", info.ui, "--keys", "Escape");
    // The sidebar's search opens from its button into a field of the same name.
    await ui("click", info.ui, "--name", "Search bots and messages");
    const [searchField] = refsNamed(await ui("snapshot", info.ui, "--interactive"), "Search bots and messages", "textbox");
    expect(searchField).toBeDefined();
    await ui("type", info.ui, "--ref", searchField, "--text", "zebra");
    await expect.poll(async () => (await ui("eval", info.ui, "--js", "[...document.querySelectorAll('mark')].some(mark => mark.textContent === 'zebra')")).result, { timeout: 10_000 }).toBe(true);
    await ui("eval", info.ui, "--js", "[...document.querySelectorAll('mark')].find(mark => mark.textContent === 'zebra').closest('button').click(); true");
    await expect.poll(highlighted, { timeout: 10_000 }).toBe("zebra");
    launched.child.send("stop");
    await waitForExit(launched.child, { graceMs: 30_000 });
    expect(launched.child.exitCode).toBe(0);
  }, LAUNCH_TIMEOUT_MS + 90_000);

  run("saves a Pi connection on Enter, keeps keys private, and retains failed drafts", async () => {
    launched = await launch([]);
    const { info } = launched;
    const evaluate = async (js: string) => (await ui("eval", info.ui, "--js", js)).result;
    const click = (name: string) => ui("click", info.ui, "--name", name);
    const form = 'document.querySelector("[data-pi-connection-form]")';
    const keyInput = `${form}?.querySelector("input[type=password]")`;
    await evaluate(`(() => {
      const original = window.fetch.bind(window);
      window.connectionSaves = [];
      window.catalogReads = [];
      window.rejectConnectionSave = false;
      window.fetch = (url, init = {}) => {
        if (String(url) === '/api/instances/pi-agent/models') {
          window.catalogReads.push(JSON.parse(init.body));
          return Promise.resolve(Response.json({ models: ['fixture-model'] }));
        }
        if (String(url) === '/api/instances/pi-agent' && init.method === 'POST') {
          window.connectionSaves.push(JSON.parse(init.body));
          if (window.rejectConnectionSave) return Promise.resolve(Response.json({ error: 'Fixture save rejected' }, { status: 503 }));
        }
        return original(url, init);
      };
      return true;
    })()`);
    await click("You");
    await click("Settings");
    await expect.poll(() => evaluate(`(() => {
      document.querySelector('[data-settings-page="ai"]')?.click();
      return Boolean(document.querySelector('[data-settings-block="pi-model-connections"]'));
    })()`), { timeout: 10_000 }).toBe(true);
    const open = async () => {
      await click("Edit connection");
      await expect.poll(() => evaluate(`Boolean(${form})`)).toBe(true);
      expect(await evaluate(`${keyInput}.value`)).toBe("");
      expect(await evaluate(`${keyInput}.type`)).toBe("password");
    };
    const typeKey = async (key: string) => {
      await evaluate(`${keyInput}.focus(); ${keyInput}.select(); true`);
      await ui("press", info.ui, "--keys", "Backspace");
      await ui("type", info.ui, "--ref", refsNamed(await ui("snapshot", info.ui), "API key", "textbox")[0]!, "--text", key);
    };
    const storedKey = () => JSON.parse(readFileSync(join(info.dataDir, "config.json"), "utf8")).instances["pi-agent"].config.key;
    await open();
    await typeKey("fixture-replacement-key");
    await evaluate("document.querySelector('[data-pi-read-models]').click(); true");
    await expect.poll(() => evaluate("window.catalogReads.length")).toBe(1);
    expect(await evaluate("window.catalogReads[0].key")).toBe("fixture-replacement-key");
    await ui("press", info.ui, "--keys", "Enter");
    await expect.poll(() => evaluate(`Boolean(${form})`)).toBe(false);
    const replacementRef = storedKey();
    expect(replacementRef).toMatch(/^credential:/);
    expect(await evaluate("window.connectionSaves.at(-1).key")).toBe("fixture-replacement-key");
    expect(await evaluate("document.body.textContent")).not.toContain("fixture-replacement-key");
    await open();
    await click("Save");
    await expect.poll(() => evaluate(`Boolean(${form})`)).toBe(false);
    expect(storedKey()).toBe(replacementRef);
    expect(await evaluate("Object.hasOwn(window.connectionSaves.at(-1), 'key')")).toBe(false);
    await open();
    await typeKey("fixture-refused-draft");
    await evaluate("window.rejectConnectionSave = true");
    await ui("press", info.ui, "--keys", "Enter");
    await expect.poll(() => evaluate(`${form}.querySelector('[role=alert]')?.textContent`)).toContain("Fixture save rejected");
    expect(await evaluate(`${keyInput}.value`)).toBe("fixture-refused-draft");
    expect(storedKey()).toBe(replacementRef);
    await evaluate("window.rejectConnectionSave = false");
    await evaluate(`${keyInput}.focus(); true`);
    await ui("press", info.ui, "--keys", "Enter");
    await expect.poll(() => evaluate(`Boolean(${form})`)).toBe(false);
    const recoveredRef = storedKey();
    expect(recoveredRef).toMatch(/^credential:/);
    expect(recoveredRef).not.toBe(replacementRef);
    expect(await evaluate("window.connectionSaves.at(-1).key")).toBe("fixture-refused-draft");
    await open();
    await typeKey("fixture-cancelled-draft");
    await click("Cancel");
    await expect.poll(() => evaluate(`Boolean(${form})`)).toBe(false);
    expect(storedKey()).toBe(recoveredRef);
    const instances = await fetch(info.url + "/api/instances").then(response => response.json());
    expect(JSON.stringify(instances)).not.toContain("fixture-refused-draft");
    mkdirSync(evidenceDir, { recursive: true });
    await ui("screenshot", info.ui, "--out", join(evidenceDir, "pi-connection-saved.png"));
    launched.child.send("stop");
    await waitForExit(launched.child, { graceMs: 30_000 });
    expect(launched.child.exitCode).toBe(0);
    expect(existsSync(info.dataDir)).toBe(false);
  }, LAUNCH_TIMEOUT_MS + 180_000);

  run("sends a turn from the composer and shows the reply and the scripted tool chip", async () => {
    launched = await launch(["--tool-calls", TOOL_CALLS]);
    const { info } = launched;
    expect(info.ui).toBe(join(info.dataDir, "ui.json"));
    expect(existsSync(info.ui)).toBe(true);
    const handle = JSON.parse(readFileSync(info.ui, "utf8"));
    expect(handle).toMatchObject({ url: info.url, previewUrl: info.previewUrl, botId: info.botId, home: info.dataDir, session: `aibot-ui-${new URL(info.url).port}` });
    expect(existsSync(handle.binary)).toBe(true);

    const dry = await ui("flag", info.ui, "--set", "features.showToolCalls=true", "--dry-run");
    expect(dry).toMatchObject({ ok: true, dryRun: true, patch: { features: { showToolCalls: true } } });
    const flagged = await ui("flag", info.ui, "--set", "features.showToolCalls=true");
    expect(flagged).toMatchObject({ ok: true, features: { showToolCalls: true } });
    expect(flagged.features).toMatchObject({ skillAuthoring: true });

    const savedBot = async () => (await fetch(`${info.url}/api/bots`).then((response) => response.json())).bots.find((bot: any) => bot.id === info.botId);
    const originalBot = await savedBot();
    const originalModel = originalBot.modelSelection.model;
    const models = await runControlAiBot(["models", "--url", info.url]) as any;
    const options = models.instances.find((instance: any) => instance.instanceId === originalBot.modelSelection.instanceId).models.options;
    const originalLabel = options.find((option: any) => option.id === originalModel).label;
    // A model the installed CLI is too old for is listed but cannot be picked.
    const nextModel = options.find((option: any) => option.id !== originalModel && !option.needsCliUpdate);
    // The picker sets the bot's model, which every chat of it uses.
    const threadModel = async () => (await savedBot()).tasks.find((task: any) => task.threadId === originalBot.threadId).modelSelection.model;
    await ui("eval", info.ui, "--js", "document.querySelector('[data-model-pill]').click(); true");
    await expect.poll(async () => (await ui("snapshot", info.ui)).snapshot, { timeout: 10_000 }).toContain('dialog "Choose model"');
    mkdirSync(evidenceDir, { recursive: true });
    await ui("screenshot", info.ui, "--out", join(evidenceDir, "model-picker.png"));
    const pickModel = async (label: string) => {
      let matches: Array<[string, { role: string; name: string }]> = [];
      await expect.poll(async () => {
        const snapshot = await ui("snapshot", info.ui);
        matches = Object.entries(snapshot.refs as Record<string, { role: string; name: string }>)
          .filter(([, entry]) => entry.role === "button" && entry.name.startsWith(label + " ·"));
        return matches.length;
      }, { timeout: 10_000 }).toBe(1);
      await ui("click", info.ui, "--ref", "@" + matches[0]![0]);
    };
    await pickModel(nextModel.label);
    await expect.poll(async () => (await savedBot()).modelSelection.model, { timeout: 10_000 }).toBe(nextModel.id);
    expect(await threadModel()).toBe(nextModel.id);
    await expect.poll(async () => (await ui("eval", info.ui, "--js", "Boolean(document.querySelector('[data-simple-model-menu]'))")).result).toBe(false);
    await ui("eval", info.ui, "--js", "document.querySelector('[data-model-pill]').click(); true");
    const modelSnapshot = await ui("snapshot", info.ui, "--interactive");
    expect(modelSnapshot.ok).toBe(true);
    await pickModel(originalLabel);
    await expect.poll(async () => (await savedBot()).modelSelection.model, { timeout: 10_000 }).toBe(originalModel);
    expect(await threadModel()).toBe(originalModel);
    expect((await savedBot()).approvalMode).toBe(originalBot.approvalMode);
    // The menu is still open after that pick; close it before using the composer.
    await ui("press", info.ui, "--keys", "Escape");
    await expect.poll(async () => (await ui("eval", info.ui, "--js", "String(Boolean(document.querySelector('[data-simple-model-menu]')))")).result,
      { timeout: 10_000 }).toBe("false");

    const before = await ui("snapshot", info.ui, "--interactive");
    expect(before.ok).toBe(true);
    const [composer, ...moreComposers] = refsNamed(before, "Message Pepper", "textbox");
    expect(composer).toMatch(/^@e\d+$/);
    expect(moreComposers).toEqual([]);
    expect(before.snapshot).not.toContain(REPLY);

    const typed = await ui("type", info.ui, "--ref", composer, "--text", "hello");
    expect(typed).toMatchObject({ ok: true, target: composer, typed: "hello" });
    const pressed = await ui("press", info.ui, "--keys", "Enter");
    expect(pressed).toMatchObject({ ok: true, pressed: "Enter" });

    const settled = await ui("wait-settle", info.ui, "--timeout", "60");
    expect(settled).toMatchObject({ ok: true, status: "settled", browser: { state: "networkidle" }, renderer: { rendered: true } });
    expect((settled.bots as Array<{ busy: boolean }>).every((bot) => !bot.busy)).toBe(true);

    const after = await ui("snapshot", info.ui);
    expect(after.ok).toBe(true);
    const tree = after.snapshot as string;
    // The sidebar row previews the reply too; read the transcript landmark.
    const transcriptStart = tree.indexOf('log "Conversation with Pepper"');
    expect(transcriptStart).toBeGreaterThan(-1);
    const transcript = tree.slice(transcriptStart);
    expect(transcript).toContain('StaticText "hello"'); // the sent turn
    expect(transcript).toContain(`StaticText "${REPLY}"`);
    expect(transcript).toContain('StaticText "Run a command"');
    expect(transcript).toContain("Did 4 tool calls");
    expect(tree).not.toContain("Not logged in");
    expect(tree).not.toContain("Execution timeline");
    expect(await runControlAiBot(["doctor", "--url", info.url])).toMatchObject({ ok: true });
    await expect(ui("click", info.ui, "--name", "Deliberately missing QA control")).rejects.toThrow("no element is named");

    // Planted with the same delay the real control has: a --name lookup that
    // lands a tick early must still click it.
    await ui("eval", info.ui, "--js", `(() => {
      const late = document.createElement("button");
      late.textContent = "Late QA control";
      late.setAttribute("aria-label", "Late QA control");
      // Keep this synthetic target inside the viewport: appending a normal
      // flow sibling below the full-height app makes click scroll the app
      // out of view, interfering with the real controls exercised next.
      late.style.cssText = 'position:fixed;top:0;left:0;z-index:2147483647';
      setTimeout(() => document.body.appendChild(late), 1500);
      return "planted";
    })()`);
    expect(await ui("click", info.ui, "--name", "Late QA control")).toMatchObject({ ok: true });
    await ui("eval", info.ui, "--js", `document.querySelector('[aria-label="Late QA control"]').remove()`);

    mkdirSync(evidenceDir, { recursive: true });
    const shotPath = join(evidenceDir, "chat-ui.png");
    const shot = await ui("screenshot", info.ui, "--out", shotPath);
    expect(shot).toMatchObject({ ok: true, path: shotPath });
    const png = readFileSync(shotPath);
    expect(png.length).toBeGreaterThan(1_000);
    expect(png.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));

    await ui("click", info.ui, "--name", "Execution records");
    await expect.poll(async () => (await ui("snapshot", info.ui)).snapshot, { timeout: 10_000 }).toContain("Execution records");
    await expect.poll(async () => (await ui("eval", info.ui, "--js", "(() => { const summary = document.querySelector('article details > summary'); summary?.click(); return Boolean(summary); })()")).result,
      { timeout: 10_000 }).toBe(true);
    const inspected = await vi.waitFor(async () => {
      const snapshot = await ui("snapshot", info.ui);
      expect(snapshot.snapshot).toContain('tab "Events" [selected');
      return snapshot;
    }, { timeout: 10_000 });
    const runLog = inspected.snapshot as string;
    expect(runLog).toContain("pnpm control:ai-bot doctor");
    expect(runLog).toContain("pnpm control:ai-bot ui click --name Missing");
    expect(runLog).toContain('StaticText "Failed"');
    await ui("screenshot", info.ui, "--out", join(evidenceDir, "execution-records.png"));
    await expect.poll(async () => (await ui("snapshot", info.ui)).snapshot, { timeout: 10_000 }).toContain("turn.started");
    const [rawTab] = refsNamed(await ui("snapshot", info.ui), "Raw", "tab");
    expect(rawTab).toBeDefined();
    await ui("click", info.ui, "--ref", rawTab);
    expect((await ui("snapshot", info.ui)).snapshot).toContain('tab "Raw" [selected');
    await ui("press", info.ui, "--keys", "Escape");
    await expect.poll(async () => (await ui("snapshot", info.ui)).snapshot).not.toContain('tab "Raw"');

    const logs = await ui("console", info.ui);
    expect(logs.ok).toBe(true);
    expect((logs.messages as Array<{ type: string; text: string }>).filter((message) => message.type === "error")).toEqual([]);
    const title = await ui("eval", info.ui, "--js", "document.title");
    expect(title).toMatchObject({ ok: true, result: "Isolated AI Bot Chat" });

    launched.child.send("stop");
    await waitForExit(launched.child, { graceMs: 30_000 });
    expect(launched.child.exitCode).toBe(0);
    expect(existsSync(info.dataDir)).toBe(false);
    expect(existsSync(info.logPath)).toBe(true);
    await expect(ui("snapshot", info.ui)).rejects.toThrow("could not read the ui handle");
  }, LAUNCH_TIMEOUT_MS + 120_000);
});
