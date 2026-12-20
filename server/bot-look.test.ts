import { describe, expect, it } from "vitest";

import { botAvatarCharacters } from "../shared/ono-avatar.ts";
import { freshLook, STARTER_COLORS } from "./bot-look.ts";

describe("a new bot's first look", () => {
  it("draws from character shapes, never a metal colour", () => {
    expect(STARTER_COLORS).not.toContain("silver");
    expect(STARTER_COLORS).not.toContain("chrome");
    const draws = botAvatarCharacters.map((_, i) => freshLook([], () => (i + 0.5) / botAvatarCharacters.length).mascotBody);
    expect(draws).toEqual(botAvatarCharacters.map(({ id }) => `ono-${id}`));
  });

  it("avoids worn shapes including legacy avatars until all characters are in use", () => {
    const bots = [undefined, "cursor", "circle", "squircle", "star"].map(mascotBody => ({ color: "blue" as const, mascotBody }));
    const used = new Set<string>(["ono-ring", "ono-orb", "ono-square", "ono-star"]);
    while (used.size < botAvatarCharacters.length) {
      const { mascotBody } = freshLook(bots, () => 0);
      expect(used.has(mascotBody)).toBe(false);
      bots.push({ color: "blue", mascotBody });
      used.add(mascotBody);
    }
    expect(freshLook(bots, () => 0.999).mascotBody).toBe("ono-bear");
  });

  it("picks its colour at random, preferring one no bot here wears yet", () => {
    expect(freshLook([], () => 0).color).not.toBe(freshLook([], () => 0.999).color);
    const worn = [{ color: "red" as const }, { color: "blue" as const }];
    for (const roll of [0, 0.3, 0.6, 0.999]) expect(["red", "blue"]).not.toContain(freshLook(worn, () => roll).color);
  });
});
