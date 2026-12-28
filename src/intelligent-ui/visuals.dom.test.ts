// @vitest-environment happy-dom
import { createElement as h } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { afterAll, afterEach, expect, it, vi } from "vitest";
import { Chart } from "./visuals.tsx";
import type { ChartProps } from "./validate.ts";

const slider = {label:"每天工作", min:1, max:3, step:1, value:2, unit:"小时"};
const host = document.body.appendChild(document.createElement("div"));
const root = createRoot(host);
const onSelect = vi.fn();
function render(labels: string[], type: ChartProps["type"] = "bar", control = slider) {
  const chart = {type, xKey:"时间", yKey:"天数", unit:"天", data:labels.map((x,i)=>({时间:x, 天数:12/(i+1)}))};
  flushSync(() => root.render(h(Chart, { chart, slider:control, onSelect })));
  return Array.from(host.querySelectorAll<HTMLElement>(".point"));
}

afterEach(() => {
  flushSync(() => root.render(null));
  onSelect.mockClear();
});
afterAll(() => { root.unmount(); host.remove(); });

it.each(["bar","line"] as const)("previews %s points without changing the slider until activation", async type => {
  const points = render(["1 小时","2 小时","3 小时"], type);
  const preview = () => host.querySelector(".plot-value")?.textContent;
  expect(preview()).toBe("2 小时 · 6天");
  expect(points.map(p=>p.tabIndex)).toEqual([-1,0,-1]);
  flushSync(() => points[0].dispatchEvent(new PointerEvent("pointerover", {bubbles:true,pointerType:"mouse"})));
  await vi.waitFor(() => expect(preview()).toBe("1 小时 · 12天"));
  expect(points[1].getAttribute("aria-current")).toBe("true");
  flushSync(() => points[0].dispatchEvent(new PointerEvent("pointerout", {bubbles:true})));
  await vi.waitFor(() => expect(preview()).toBe("2 小时 · 6天"));
  flushSync(() => points[1].focus());
  flushSync(() => points[1].dispatchEvent(new KeyboardEvent("keydown", {key:"ArrowRight",bubbles:true})));
  expect(document.activeElement).toBe(points[2]);
  expect(preview()).toBe("3 小时 · 4天");
  expect(onSelect).not.toHaveBeenCalled();
  expect(points[2].tagName).toBe("BUTTON");
  expect(points[2].getAttribute("type")).toBe("button");
  flushSync(() => points[2].click());
  expect(onSelect.mock.calls).toEqual([[3]]);
  flushSync(() => points[2].blur());
  expect(preview()).toBe("2 小时 · 6天");
});

it("does not infer a control from a partial, reordered, duplicate or differently labelled axis", () => {
  for (const labels of [["1小时","2小时"],["2小时","1小时","3小时"],["1小时","1小时","3小时"],
    ["1小时","2天","3小时"],["1","2","3"],["1小时","2小时","3 小 时"]]) {
    const points = render(labels);
    expect(host.querySelector("button,[aria-current]")).toBeNull();
    flushSync(() => points[0].focus());
    expect(host.querySelector(".plot-value")?.textContent).toContain("12天");
    points[0].click();
    expect(onSelect).not.toHaveBeenCalled();
  }
});

it("selects a parsed decimal step without exceeding the maximum", () => {
  const points = render(["0.1小时","0.2小时","0.3小时"],"bar",{...slider,min:0.1,max:0.3,step:0.1,value:0.2});
  points[2].click();
  expect(onSelect).toHaveBeenCalledWith(0.3);
});

it("accepts one consistent unit across the full daily-hours axis", () => {
  const control = {...slider, value:5, max:8, unit:"小时/天"};
  const labels = Array.from({length:8}, (_,i) => (i+1)+" 小时");
  const points = render(labels,"bar",control);
  expect(points[4].getAttribute("aria-current")).toBe("true");
  points[5].click();
  expect(onSelect.mock.calls).toEqual([[6]]);
  const full = labels.map(s=>s+"/天");
  expect(render(full,"bar",control)[7].tagName).toBe("BUTTON");
  for (const mixed of [[labels[0],...full.slice(1)],[full[0],...labels.slice(1)]]) {
    render(mixed,"bar",control);
    expect(host.querySelector("button,[aria-current]")).toBeNull();
  }
});

it("keeps a single keyboard entry when a focused data point disappears", () => {
  const points = render(["January","February","March"]);
  flushSync(() => points[0].focus());
  flushSync(() => points[0].dispatchEvent(new KeyboardEvent("keydown", {key:"End", bubbles:true})));
  expect(document.activeElement).toBe(points[2]);
  const shorter = render(["January","February"]);
  expect(shorter.map(p => p.tabIndex)).toEqual([0,-1]);
  expect(host.querySelector(".plot-value")).toBeNull();
  expect(onSelect).not.toHaveBeenCalled();
});
