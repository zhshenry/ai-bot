import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { botBodySchema } from "../../shared/bot-body";
import { ONO_BODY_IDS } from "../../shared/ono-avatar";
import { ONO_COLORS, onoActivity } from "@/lib/ono-mascot";
import { BotAvatar, MausAvatar } from "./Avatar";

describe("ONOSAN mascot identity", () => {
  it("accepts all 24 bodies through the persisted Bot profile schema", () => {
    for (const body of ONO_BODY_IDS) expect(botBodySchema.parse(body)).toBe(body);
    expect(botBodySchema.safeParse("ono-unknown").success).toBe(false);
  });

  it("renders every shape and palette without canvas, preserving eye-free graphics", () => {
    for (const bodyId of ONO_BODY_IDS) for (const color of ONO_COLORS) {
      const html = renderToStaticMarkup(createElement(MausAvatar, { bodyId, color, animated: false }));
      expect(html).not.toContain("canvas");
      expect(html).not.toContain("{{");
      expect(html).toContain(`data-figure="${bodyId.slice(4)}"`);
      expect(html.includes('class="ono-avatar-eyes"')).toBe(ONO_BODY_IDS.indexOf(bodyId) < 12);
      expect(html).toContain('data-static="true"');
    }
  });

  it("keeps independent SVG paint and clip references when many bots share a view", () => {
    const html = renderToStaticMarkup(createElement("div", null, ...["ono-ring", "ono-square"].map((mascotBody) =>
      createElement(BotAvatar, { key: mascotBody, bot: { name: mascotBody, color: "blue", mascotBody: mascotBody as "ono-ring" | "ono-square" } }))));
    const ids = [...html.matchAll(/id="([^"]+)"/g)].map((match) => match[1]);
    expect(new Set(ids).size).toBe(ids.length);
    for (const [, id] of html.matchAll(/url\(#([^)]*)\)/g)) expect(ids).toContain(id);
  });

  it("keeps the original eyes despite saved face choices and preserves portraits and existing body tints", () => {
    const bot = { name: "AI Bot", color: "blue" as const, mascotBody: "ono-square" as const, mascotBodyColor: "#123456", mascotFaceColor: "white" as const };
    const html = renderToStaticMarkup(createElement(BotAvatar, { bot, state: "sleeping", animated: false }));
    expect(html).toContain('stop-color="#123456"');
    expect(html).toContain('fill="#172A63"');
    expect(html).toContain('width="10.5" height="21"');
    const portrait = renderToStaticMarkup(createElement(BotAvatar, { bot: { ...bot, avatarCrop: "circle", avatarUrl: "/api/attachments/test.png" } }));
    expect(portrait).toContain("<img");
    expect(portrait).not.toContain("ono-avatar");
  });

  it("maps work, hand-off, waiting, completion and interruption to distinct motions", () => {
    expect(onoActivity("idle")).toBe("idle");
    expect(onoActivity("working")).toBe("working");
    expect(onoActivity("sending")).toBe("sending");
    expect(onoActivity("loading")).toBe("waiting_bot");
    expect(onoActivity("idle", "success")).toBe("done");
    expect(onoActivity("sad")).toBe("interrupted");
  });
});
