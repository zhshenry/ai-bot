import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { StoreProvider, type Bot } from "@/state/store";
import { MASCOT_BODIES } from "../../shared/mascot-bodies";
import { botAvatarCharacters } from "../../shared/ono-avatar";
import { bodyName } from "@/lib/mascot-names";
import { BotProfileAvatarCard } from "./BotProfileAvatarCard";
import { BotEditorContext } from "./bot-settings/BotEditorContext";
import { api } from "@/state/store";

function makeBot(overrides: Partial<Bot> = {}): Bot {
  return {
    id: "bot-1",
    threadId: "thread-1",
    name: "Maus",
    title: "Maus",
    description: "",
    notifications: false,
    color: "green",
    unread: false,
    modelSelection: { instanceId: "local", model: "test-model" },
    messages: [],
    ...overrides,
  };
}

function renderCard(bot: Bot, draft = false) {
  return renderToStaticMarkup(
    createElement(
      StoreProvider,
      null,
      createElement(BotEditorContext.Provider, { value: { request: api, draft } }, createElement(BotProfileAvatarCard, {
        bot,
        activeState: "idle",
        mascotMotion: null,
        onPatch: vi.fn(),
      })),
    ),
  );
}

describe("BotProfileAvatarCard body picker", () => {
  it("keeps upload and mascot choices in drafts while generation stays in the saved bot editor", () => {
    const draft = renderCard(makeBot(), true);
    expect(draft).not.toContain("Generate with AI");
    expect(draft).not.toContain('aria-label="Avatar generation direction"');
    expect(draft).toContain("Upload image");
    expect(draft).toContain("Reset mascot");
    expect(draft).toContain('data-ono-picker');
    expect(renderCard(makeBot())).toContain("Generate with AI");
  });
  it("renders one option per body catalog entry, labeled by name", () => {
    const markup = renderCard(makeBot());

    expect(markup).toContain('aria-label="Body"');
    for (const { id } of botAvatarCharacters) {
      expect(markup).toContain(`aria-label="Use the ${bodyName(`ono-${id}`)} body"`);
    }
  });

  it("omits festival, expression and custom color controls", () => {
    const markup = renderCard(makeBot({ mascotBody: "jalebi", mascotExpression: "proud" }));
    expect(markup).not.toContain('data-festival-bodies');
    expect(markup).not.toContain('>Expression<');
    expect(markup).not.toContain('data-avatar-face-color');
    expect(markup).not.toContain('type="color"');
    expect(markup).toContain('data-ono-picker');
  });

  it("marks the ONOSAN ring selected for a default mascot", () => {
    const markup = renderCard(makeBot());

    expect(markup.match(/<button[^>]*data-ono-body="ono-ring"[^>]*>/)?.[0]).toContain('aria-pressed="true"');
    expect(markup.match(/<button[^>]*data-ono-body="ono-star"[^>]*>/)?.[0]).toContain('aria-pressed="false"');
  });

  it("reflects an explicitly chosen body", () => {
    const markup = renderCard(makeBot({ mascotBody: "ono-star" }));

    expect(markup.match(/<button[^>]*data-ono-body="ono-star"[^>]*>/)?.[0]).toContain('aria-pressed="true"');
    expect(markup.match(/<button[^>]*data-ono-body="ono-ring"[^>]*>/)?.[0]).toContain('aria-pressed="false"');
  });

  it("offers zoom and drag framing for a custom image", () => {
    const markup = renderCard(makeBot({
      avatarUrl: "/api/attachments/cat.webp",
      avatarCrop: "circle",
      avatarZoom: 1.5,
    }));
    expect(markup).toContain('aria-label="Zoom avatar"');
    expect(markup).toContain("Drag the picture to reposition it");
    expect(markup).toContain("150%");
    expect(markup).toContain("Reset framing");
  });

  it("hides zoom controls for the mascot", () => {
    const markup = renderCard(makeBot());
    expect(markup).not.toContain('aria-label="Zoom avatar"');
  });

  it("hides the body picker for flat crops that have no mascot to wear one", () => {
    const markup = renderCard(makeBot({ avatarCrop: "circle" }));

    expect(markup).not.toContain(">Body<");
    expect(markup).not.toContain(`aria-label="Use the ${MASCOT_BODIES.cursor.name} body"`);
  });

  it("hides the body picker for every flat crop, not just circle", () => {
    for (const crop of ["rounded", "square"] as const) {
      const markup = renderCard(makeBot({ avatarCrop: crop }));

      expect(markup).not.toContain(">Body<");
    }
  });
});

function colorButton(markup: string, color: string): string {
  const tag = markup.match(new RegExp(`<button[^>]*aria-label="Use ${color} mascot color"[^>]*>`))?.[0];
  expect(tag, `${color} color button`).toBeDefined();
  return tag ?? "";
}

describe("BotProfileAvatarCard color picker", () => {
  it("keeps the color picker for a custom photo in every flat crop", () => {
    for (const crop of ["circle", "rounded", "square"] as const) {
      const markup = renderCard(makeBot({ avatarUrl: "/api/attachments/cat.webp", avatarCrop: crop, color: "blue" }));

      expect(markup).toContain(">Color<");
      expect(colorButton(markup, "blue")).toContain('aria-pressed="true"');
      expect(colorButton(markup, "green")).toContain('aria-pressed="false"');
      expect(markup).not.toContain(">Expression<");
    }
  });

  it("shows the color picker for the mascot too", () => {
    const markup = renderCard(makeBot());

    expect(markup).not.toContain(">Expression<");
    expect(markup).toContain(">Color<");
    expect(markup).toContain('aria-label="Use green mascot color"');
  });
});
