// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { APP_LIMITS } from "../../shared/app";

const folder = join(process.cwd(), "skills", "social-posts");
const template = readFileSync(join(folder, "posts.html"), "utf8");
const pageScript = [...template.matchAll(/<script>([\s\S]*?)<\/script>/g)].at(-1)![1]!;
const DATA_BLOCK = /<script id="posts-data" type="application\/json">\s*([\s\S]*?)\s*<\/script>/;

function mount(data: unknown): void {
  const json = typeof data === "string" ? data : JSON.stringify(data);
  const script = document.createElement("script");
  script.id = "posts-data";
  script.type = "application/json";
  script.textContent = json;
  document.head.replaceChildren(script);
  document.body.innerHTML = '<main id="root"></main>';
  new Function(pageScript)();
}
const post = (platforms: Record<string, unknown>, rest: Record<string, unknown> = {}) => ({ account: { name: "Ada Stone", handle: "ada" }, posts: [{ title: "T", platforms, ...rest }] });
const panel = (id: string) => document.querySelector(`[data-panel="${id}"]`)!;
const checks = (id: string) => [...panel(id).querySelectorAll(".checks li")].map((item) => item.textContent ?? "");
const warnings = (id: string) => [...panel(id).querySelectorAll(".checks li.warn")].map((item) => item.textContent ?? "");
const images = (count: number) => Array.from({ length: count }, (_, index) => ({ src: `${index}.png` }));

describe("social-posts template", () => {
  it("is self-contained, carries its licence notices and leaves room for a bot's data", () => {
    const code = template.replace(/<!--[\s\S]*?-->/, "").replace(/\/\*[\s\S]*?\*\//g, "");
    expect(code).not.toMatch(/(?:src|href)="https?:/);
    expect(code).not.toMatch(/<script[^>]+src=|<link\b|@import/);
    expect(template).toContain("Copyright (c) 2026 Tushar Bhardwaj");
    expect(template).toContain("Lucide Contributors");
    expect(readFileSync(join(process.cwd(), "NOTICE"), "utf8")).toContain("third_party/minimock/LICENSE");
    expect(Buffer.byteLength(template)).toBeLessThan(APP_LIMITS.htmlBytes / 4);
    expect(() => JSON.parse(DATA_BLOCK.exec(template)![1]!)).not.toThrow();
  });

  it("shows the sample with one tab per platform, one card at a time, and says it is a preview", () => {
    mount(DATA_BLOCK.exec(template)![1]!);
    const tabs = [...document.querySelectorAll<HTMLElement>("[data-tab]")];
    expect(tabs.map((tab) => tab.dataset.tab)).toEqual(["instagram", "linkedin", "x", "threads", "facebook", "reels"]);
    expect(document.querySelectorAll(".card-wrap:not(.off)")).toHaveLength(1);
    tabs[1]!.click();
    expect(panel("linkedin").classList.contains("off")).toBe(false);
    expect(panel("instagram").classList.contains("off")).toBe(true);
    expect(template).toMatch(/Preview: a close likeness/);
  });

  it("counts perceived characters for the local preview without claiming X publishing limits", () => {
    mount(post({ x: { text: "a".repeat(280) } }));
    expect(warnings("x")).toEqual([]);
    mount(post({ x: { text: "a".repeat(281) } }));
    expect(checks("x")[0]).toContain("281 characters");
    expect(warnings("x")).toEqual([]);
    mount(post({ x: { text: `${"a".repeat(278)}👨‍👩‍👧‍👦` } }));
    expect(checks("x")[0]).toContain("279 characters");
    mount(post({ x: { text: `${"中".repeat(140)}a` } }));
    expect(checks("x")[0]).toContain("141 characters");
    mount(post({ x: { text: `https://example.com/${"p".repeat(400)}` } }));
    expect(checks("x")[0]).toContain("420 characters");
    expect(checks("x")[1]).toContain("Check the platform's current rules before publishing");
  });

  it("summarizes local content without asserting current platform publishing limits", () => {
    mount(post({
      threads: { text: `${"a".repeat(497)}👍` },
      linkedin: { text: "a".repeat(3001), media: images(301) },
      instagram: { text: `${"#tag ".repeat(31)}${"@me ".repeat(21)}`, media: images(21) },
      x: { text: "hi", media: images(5) },
      facebook: { text: "a".repeat(70000), media: images(30) },
      tiktok: { text: "a".repeat(2201), media: [{ video: "", poster: "" }] },
      reels: { text: "a".repeat(2201), media: [{ video: "", width: 1920, height: 1080, duration: 901 }] },
      shorts: { media: [{ video: "", width: 1920, height: 1080, duration: 181 }] },
    }));
    expect(checks("threads")[0]).toContain("498 characters");
    expect(checks("linkedin")[0]).toContain("3001 characters · 301 media items");
    expect(checks("instagram")[0]).toContain("21 media items · 31 hashtags · 21 mentions");
    expect(checks("x")[0]).toContain("2 characters · 5 media items");
    expect(checks("facebook")[0]).toContain("70000 characters · 30 media items");
    for (const id of ["threads", "linkedin", "instagram", "x", "facebook", "tiktok", "reels", "shorts"]) {
      expect(warnings(id)).toEqual([]);
      expect(checks(id)[1]).toContain("preview only. Check the platform's current rules before publishing");
    }
  });

  it("summarizes a TikTok photo draft without inventing a publishing quota", () => {
    mount(post({ tiktok: { text: "a".repeat(3000), media: images(2) } }));
    expect(warnings("tiktok")).toEqual([]);
    expect(checks("tiktok")[0]).toContain("3000 characters · 2 media items");
  });

  it("retains the full LinkedIn draft without a claimed server cutoff", () => {
    mount(post({ linkedin: { text: `${"a".repeat(140)} end of hook, and more words after it` } }));
    expect(warnings("linkedin")).toEqual([]);
    expect(panel("linkedin").querySelector(".clip")!.textContent).toContain("end of hook, and more words after it");
    expect(checks("linkedin")[0]).toContain("177 characters");
    mount(post({ linkedin: { text: "a".repeat(150) } }));
    expect(checks("linkedin")[0]).toContain("150 characters");
  });

  it("keeps differently shaped draft images without claiming a platform validation result", () => {
    mount(post({ instagram: { media: [{ src: "a.png", width: 2400, height: 800 }] } }));
    expect(panel("instagram").querySelector(".frame img")!.getAttribute("src")).toBe("a.png");
    expect(checks("instagram")[0]).toContain("1 media items");
    mount(post({ instagram: { media: [{ src: "a.png", width: 1080, height: 1350 }] } }));
    expect(warnings("instagram")).toEqual([]);
    mount(post({ instagram: { media: [{ src: "a.png", width: 1080, height: 1350 }, { src: "b.png", width: 1080, height: 1080 }] } }));
    expect(panel("instagram").querySelectorAll(".swipe-item")).toHaveLength(2);
    expect(checks("instagram")[0]).toContain("2 media items");
  });

  it("draws a swipeable carousel with dots on Instagram and a paged document on LinkedIn", () => {
    const slides = [{ layout: "cover", title: "One" }, { layout: "points", title: "Two", points: ["a", "b"] }, { layout: "quote", quote: "Three" }, { html: '<b id="own">Four</b>' }];
    mount(post({ instagram: {}, linkedin: { documentTitle: "My doc" } }, { media: slides }));
    expect(panel("instagram").querySelectorAll(".swipe-item")).toHaveLength(4);
    expect(panel("instagram").querySelectorAll(".dots i")).toHaveLength(4);
    expect(panel("instagram").querySelector("[data-count]")!.textContent).toBe("1/4");
    expect(panel("linkedin").querySelector(".doc-head")!.textContent).toContain("My doc");
    expect(panel("linkedin").querySelector("[data-count]")!.textContent).toBe("1 of 4 pages");
    expect(panel("linkedin").querySelector("#own")!.textContent).toBe("Four");
    expect(panel("linkedin").querySelectorAll(".slide-points li")).toHaveLength(2);
  });

  it("plays a local video and keeps a poster and play mark on failure", () => {
    mount(post({ reels: { media: [{ video: "clip.mp4", poster: "p.jpg" }] }, shorts: { media: [{ poster: "p.jpg" }] }, tiktok: {} }));
    expect(panel("reels").querySelector("video")!.getAttribute("src")).toBe("clip.mp4");
    expect(panel("shorts").querySelector(".poster-frame .play-mark")).not.toBeNull();
    expect(panel("tiktok").querySelector(".no-video")).not.toBeNull();
    panel("reels").querySelector("video")!.dispatchEvent(new Event("error"));
    expect(panel("reels").querySelector("video")).toBeNull();
    expect(panel("reels").querySelector(".poster-frame .play-mark")).not.toBeNull();
    expect(panel("reels").querySelector(".poster-frame img")!.getAttribute("src")).toBe("p.jpg");
    expect(checks("reels")[0]).toContain("1 media items");
  });

  it("survives empty and odd data: initials, a failed image, right-to-left text and hostile words", () => {
    mount(post({ linkedin: { text: "<img src=x onerror=alert(1)> مرحبا", media: [{ src: "gone.png", alt: "Gone" }] }, facebook: { text: "" } }));
    expect(panel("linkedin").querySelector(".post-avatar")!.textContent).toBe("AS");
    expect(panel("linkedin").querySelector(".clip img")).toBeNull();
    expect(panel("linkedin").querySelector(".clip")!.getAttribute("dir")).toBe("auto");
    expect(panel("facebook").querySelector(".empty-text")).not.toBeNull();
    panel("linkedin").querySelector(".frame img")!.dispatchEvent(new Event("error"));
    expect(panel("linkedin").querySelector(".missing-image")!.textContent).toBe("Gone");
    expect(warnings("linkedin")).toEqual([]);
    expect(checks("linkedin")[1]).toContain("preview only");

    mount({ account: { avatar: "gone.png", name: "نور الهدى" }, posts: [{ platforms: { x: { text: "hi" } } }] });
    panel("x").querySelector(".post-avatar img")!.dispatchEvent(new Event("error"));
    expect(panel("x").querySelector(".post-avatar")!.textContent).toBe("نا");

    mount({ posts: [{ platforms: { nosuch: {} } }] });
    expect(document.querySelector(".problem")!.textContent).toContain("No platforms");
    mount({});
    expect(document.querySelector(".problem")!.textContent).toBe("No posts yet.");
    mount("{ not json");
    expect(document.querySelector(".problem")!.textContent).toContain("isn't valid JSON");
  });
});
