// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { useComputerPanelEntry } from "./computer-panel-focus";

it("keeps the draft focused when an already opened computer becomes visible on resize", () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const frames: FrameRequestCallback[] = [];
  vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((frame) => { frames.push(frame); return frames.length; });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  function Surface({ visible }: { visible: boolean }) {
    const ref = useComputerPanelEntry("resize-fixture", "computer", true, visible);
    return createElement("div", null, createElement("textarea"), createElement("aside", { ref, hidden: !visible }, createElement("div", { role: "tablist" }, createElement("button", { role: "tab", "aria-selected": true }, "Screen"))));
  }
  const flush = () => act(() => { while (frames.length) frames.shift()!(0); });
  try {
    act(() => root.render(createElement(Surface, { visible: true })));
    flush();
    expect(document.activeElement).toBe(host.querySelector("button"));
    act(() => root.render(createElement(Surface, { visible: false })));
    const draft = host.querySelector("textarea")!;
    draft.value = "Keep writing";
    draft.focus();
    act(() => root.render(createElement(Surface, { visible: true })));
    flush();
    expect(document.activeElement).toBe(draft);
    expect(draft.value).toBe("Keep writing");
  } finally {
    act(() => root.unmount());
    host.remove();
    vi.restoreAllMocks();
  }
});
