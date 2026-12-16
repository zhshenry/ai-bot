import { afterEach, describe, expect, it, vi } from "vitest";

import { createBottomFollower } from "./bottom-follow";

describe("createBottomFollower", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("scrolls resized content to its new bottom while following", () => {
    const calls: ScrollToOptions[] = [];
    const scroller = {
      scrollHeight: 1_240, scrollTop: 780, clientHeight: 400,
      scrollTo: (options: ScrollToOptions) => calls.push(options),
    };

    expect(createBottomFollower().follow(scroller, true)).toBe(true);
    expect(calls).toEqual([{ top: 1_240 }]);
  });

  it("glides to the bottom while a reply streams in", () => {
    const calls: ScrollToOptions[] = [];
    const scroller = {
      scrollHeight: 1_240, scrollTop: 780, clientHeight: 400,
      scrollTo: (options: ScrollToOptions) => calls.push(options),
    };

    const frames: FrameRequestCallback[] = [];
    const request = vi.fn((callback: FrameRequestCallback) => frames.push(callback));
    vi.stubGlobal("requestAnimationFrame", request);
    const follower = createBottomFollower();
    expect(follower.follow(scroller, true, true)).toBe(true);
    frames.shift()!(0);
    expect(scroller.scrollTop).toBeGreaterThan(780);
    expect(scroller.scrollTop).toBeLessThan(840);
    scroller.scrollHeight += 30;
    follower.follow(scroller, true, true);
    expect(request).toHaveBeenCalledTimes(2);
    for (let now = 16; now <= 1000 && frames.length; now += 16) frames.shift()!(now);
    expect(frames).toHaveLength(0);
    expect(scroller.scrollTop).toBe(870);
    expect(calls).toEqual([]);
  });

  it("preserves scrollback when bottom-follow is detached", () => {
    const calls: ScrollToOptions[] = [];
    const scroller = {
      scrollHeight: 1_240, scrollTop: 780, clientHeight: 400,
      scrollTo: (options: ScrollToOptions) => calls.push(options),
    };

    expect(createBottomFollower().follow(scroller, false)).toBe(false);
    expect(calls).toEqual([]);
  });
});
