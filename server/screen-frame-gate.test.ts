import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import { BrowserTurnFrames, browserNavigationFailed, screenFrameHash, screenSurfaceForTool, screenTouchingTool, settledFrameIsNews } from "./screen-frame-gate.ts";

describe("browser pictures delivered in one turn", () => {
  it("shows only the explicitly requested and verified failed page after a failed navigation", () => {
    const frames = new BrowserTurnFrames();
    frames.completed("agent_browser_open", { ok: false, browserEmpty: true, browserReading: "forbidden" });
    expect(frames.allowImage({ browserScreenshot: true, browserScreenshotRequested: true })).toBe(false);
    expect(frames.allowImage({ browserScreenshot: true, browserScreenshotRequested: "verified" })).toBe(true);
    expect(frames.skipFinal()).toBe(true);
  });

  it("does not settle a different document after a tab switch outside the turn", () => {
    let document = "t1";
    const frames = new BrowserTurnFrames(() => document);
    frames.completed("agent_browser_open", { ok: true });
    expect(frames.skipFinal()).toBe(false);
    document = "t2";
    frames.completed("agent_browser_tab_list", { ok: true });
    expect(frames.skipFinal()).toBe(true);
  });

  it("does not attach or settle an empty failed document even when the command succeeded", () => {
    const frames = new BrowserTurnFrames();
    frames.completed("agent_browser_open", { ok: true, browserEmpty: true });
    frames.completed("agent_browser_snapshot", { ok: true });
    expect(frames.allowImage({ browserScreenshot: true })).toBe(false);
    expect(frames.allowImage({ browserScreenshot: true, browserScreenshotRequested: true })).toBe(true);
    expect(frames.allowImage({})).toBe(true);
    expect(frames.skipFinal()).toBe(true);
    frames.completed("agent_browser_reload", { ok: true });
    expect(frames.skipFinal()).toBe(false);
  });

  it("keeps a useful error page and leaves the next action free to show an updated result", () => {
    const frames = new BrowserTurnFrames();
    frames.completed("agent_browser_open", { ok: true, browserReading: "forbidden" });
    expect(frames.skipFinal()).toBe(false);
    frames.delivered();
    frames.completed("agent_browser_get_text", { ok: true });
    expect(frames.skipFinal()).toBe(true);
    frames.completed("agent_browser_click", { ok: true });
    expect(frames.skipFinal()).toBe(false);
  });

  it("does not re-enable stale frames after an unexecuted refresh", () => {
    const frames = new BrowserTurnFrames();
    frames.completed("agent_browser_open", { ok: true, browserEmpty: true });
    frames.completed("agent_browser_reload", { ok: false, browserDispatch: "notOpened" });
    expect(frames.skipFinal()).toBe(true);
    expect(frames.allowImage({ browserScreenshot: true, browserScreenshotRequested: true })).toBe(false);
    expect(new BrowserTurnFrames().skipFinal()).toBe(false);
  });

  it("keeps the last picture across tab listings but forgets it on a confirmed tab change", () => {
    const frames = new BrowserTurnFrames();
    frames.delivered();
    frames.completed("browser_agent_browser_tabs", { ok: true, browserTabAction: "list" });
    expect(frames.skipFinal()).toBe(true);
    frames.completed("browser_agent_browser_tabs", { ok: true, browserTabAction: "switch" });
    expect(frames.skipFinal()).toBe(false);
    frames.completed("agent_browser_open", { ok: true, browserEmpty: true });
    frames.completed("agent_browser_tab_list", { ok: true });
    expect(frames.skipFinal()).toBe(true);
    frames.completed("agent_browser_tab_new", { ok: true });
    expect(frames.skipFinal()).toBe(false);
  });
});

it("suppresses failed navigation until a successful new page, even after reading the error", () => {
  expect(browserNavigationFailed(false, "browser_agent_browser_open", false)).toBe(true);
  expect(browserNavigationFailed(true, "agent_browser_snapshot", true)).toBe(true);
  expect(browserNavigationFailed(true, "agent_browser_tabs", true)).toBe(true);
  expect(browserNavigationFailed(true, "mcp__browser__agent_browser_open", true)).toBe(false);
});

describe("screenTouchingTool", () => {
  it("strips the Claude driver's mcp__<server>__ prefix", () => {
    expect(screenTouchingTool("mcp__computer__click")).toBe(true);
    expect(screenTouchingTool("mcp__computer__screenshot")).toBe(true);
    expect(screenTouchingTool("mcp__browser__browser_navigate")).toBe(true);
  });

  it("counts agent-browser's tools, which the engine swap left out", () => {
    expect(screenTouchingTool("mcp__browser__agent_browser_open")).toBe(true);
    expect(screenTouchingTool("agent_browser_click")).toBe(true);
    expect(screenTouchingTool("agent_browser_fill")).toBe(true);
    expect(screenTouchingTool("agent_browser_type")).toBe(true);
    expect(screenTouchingTool("agent_browser_press")).toBe(true);
    expect(screenTouchingTool("agent_browser_select")).toBe(true);
    expect(screenTouchingTool("agent_browser_check")).toBe(true);
    expect(screenTouchingTool("agent_browser_screenshot")).toBe(true);
  });

  it("still leaves agent-browser's read-only tools and waits out", () => {
    expect(screenTouchingTool("agent_browser_snapshot")).toBe(false);
    expect(screenTouchingTool("agent_browser_read")).toBe(false);
    expect(screenTouchingTool("agent_browser_get_text")).toBe(false);
    expect(screenTouchingTool("agent_browser_wait_for_text")).toBe(false);
    expect(screenTouchingTool("agent_browser_wait_for_load")).toBe(false);
  });

  it("takes the server__tool spelling the desktop's own cards use", () => {
    // A browser turn's approval card reads `browser__agent_browser_open`: the server segment without Claude's `mcp` prefix.
    expect(screenTouchingTool("browser__agent_browser_open")).toBe(true);
    expect(screenTouchingTool("browser__agent_browser_screenshot")).toBe(true);
    expect(screenSurfaceForTool("browser__agent_browser_open")).toBe("browser");
    expect(screenTouchingTool("computer__screenshot")).toBe(true);
    expect(screenSurfaceForTool("computer__screenshot")).toBe("computer");
  });

  it("keeps read-only tools out whatever prefix they arrive with", () => {
    expect(screenTouchingTool("browser__agent_browser_snapshot")).toBe(false);
    expect(screenTouchingTool("browser__agent_browser_read")).toBe(false);
    expect(screenTouchingTool("computer__computer_status")).toBe(false);
  });

  it.each(["local_vm", "computer-use", "vm2", `v${"m".repeat(31)}`])(
    "accepts the valid %s namespace in both mounted spellings",
    (namespace) => {
      for (const prefix of [`mcp__${namespace}__`, `${namespace}__`]) {
        expect(screenTouchingTool(`${prefix}screenshot`)).toBe(true);
        expect(screenSurfaceForTool(`${prefix}screenshot`)).toBe("computer");
        expect(screenTouchingTool(`${prefix}agent_browser_open`)).toBe(true);
        expect(screenSurfaceForTool(`${prefix}agent_browser_open`)).toBe("browser");
        for (const tool of ["computer_exec", "computer_status", "agent_browser_snapshot", "wait_for"])
          expect(screenTouchingTool(`${prefix}${tool}`)).toBe(false);
      }
    },
  );

  it("preserves legacy MCP names without accepting invalid desktop namespaces", () => {
    expect(screenTouchingTool("mcp__legacy.server__screenshot")).toBe(true);
    expect(screenTouchingTool("MCP__LOCAL_VM__SCREENSHOT")).toBe(true);
    expect(screenTouchingTool("legacy.server__screenshot")).toBe(false);
    expect(screenTouchingTool(`${"v".repeat(33)}__screenshot`)).toBe(false);
    expect(screenTouchingTool("2vm__screenshot")).toBe(false);
  });

  it("takes Codex's bare names and pi's server_tool names", () => {
    expect(screenTouchingTool("click")).toBe(true);
    expect(screenTouchingTool("hotkey")).toBe(true);
    expect(screenTouchingTool("computer_click")).toBe(true);
    expect(screenTouchingTool("computer_zoom")).toBe(true);
    expect(screenTouchingTool("computer_computer_batch")).toBe(true);
    expect(screenTouchingTool("browser_browser_navigate")).toBe(true);
    expect(screenTouchingTool("computer_browser_fill")).toBe(true);
  });

  const acting = [
    "screenshot", "click", "type_text", "press_key", "key_press", "scroll", "computer_batch", "open_url", "browser_click", "browser_fill",
    "browser_navigate", "browser_type", "browser_press", "browser_scroll", "browser_hover", "browser_drag",
    "browser_select_option", "browser_back", "browser_forward", "browser_screenshot",
    "double_click", "right_click", "drag", "hotkey", "move_cursor", "launch_app", "bring_to_front", "zoom",
  ];
  for (const tool of acting) {
    it(`counts: ${tool}`, () => expect(screenTouchingTool(tool)).toBe(true));
  }

  const bystanders = [
    "mcp__computer__computer_exec",
    "computer_exec",
    "computer_computer_exec",
    "computer_status", "browser_state", "browser_snapshot", "browser_read", "observation_metrics",
    "mcp__browser__browser_snapshot", "browser_browser_read",
    "start_session", "get_window_state", "get_desktop_state", "get_accessibility_tree",
    "list_windows", "list_apps", "check_permissions", "get_screen_size",
    "wait_for", "mcp__computer__wait_for", "wait_for_navigation", "browser_wait_for",
    "computer_request_help", "browser_request_takeover",
    "Bash", "Read", "mcp__agents__ask_bot", "mcp__composio__GMAIL_SEND_EMAIL", "screenshot_helper",
  ];
  for (const tool of bystanders) {
    it(`ignores: ${tool}`, () => expect(screenTouchingTool(tool)).toBe(false));
  }
});

describe("settledFrameIsNews", () => {
  const frame = "iVBORw0KGgo-frame-a";

  it("fails open when no frame has been shown yet", () => {
    expect(settledFrameIsNews(undefined, frame)).toBe(true);
  });

  it("is not news when the end frame is byte-identical to the shown one", () => {
    expect(settledFrameIsNews(screenFrameHash(frame), frame)).toBe(false);
  });

  it("is news once a single byte differs", () => {
    expect(settledFrameIsNews(screenFrameHash(frame), "iVBORw0KGgo-frame-b")).toBe(true);
  });

  it("fingerprints with sha256 over the base64, like the observation dedupe", () => {
    expect(screenFrameHash(frame)).toBe(createHash("sha256").update(frame).digest("hex"));
  });
});

describe("screenSurfaceForTool", () => {
  it("sends browser tools to the browser, whichever surface names them", () => {
    expect(screenSurfaceForTool("agent_browser_open")).toBe("browser");
    expect(screenSurfaceForTool("mcp__browser__agent_browser_click")).toBe("browser");
    expect(screenSurfaceForTool("browser_navigate")).toBe("browser");
  });

  it("sends everything else to the computer", () => {
    expect(screenSurfaceForTool("click")).toBe("computer");
    expect(screenSurfaceForTool("mcp__computer__screenshot")).toBe("computer");
    expect(screenSurfaceForTool("computer_batch")).toBe("computer");
  });

  it.each(["browser_click", "browser_fill"])("keeps desktop %s on the computer across drivers", (tool) => {
    expect(screenSurfaceForTool(`mcp__computer__${tool}`)).toBe("computer");
    expect(screenSurfaceForTool(`computer_${tool}`)).toBe("computer");
    expect(screenSurfaceForTool(`computer__${tool}`)).toBe("computer");
    expect(screenSurfaceForTool(tool)).toBe("computer");
    expect(screenSurfaceForTool(`mcp__browser__${tool}`)).toBe("browser");
    expect(screenSurfaceForTool(`browser__${tool}`)).toBe("browser");
    expect(screenSurfaceForTool(`browser_agent_${tool}`)).toBe("browser");
  });

  it("keeps a browsed page from being illustrated with an idle desktop", () => {
    expect(screenSurfaceForTool("agent_browser_open")).not.toBe(screenSurfaceForTool("launch_app"));
  });
});
