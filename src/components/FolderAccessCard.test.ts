import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setLocale, t } from "@/lib/i18n";
import type { OptionCardData } from "@/state/store";
import type { FolderAccessRequest } from "../../shared/folder-access";
import { FolderAccessCard } from "./FolderAccessCard";

const PATH = "C:\\Users\\XXXX\\AppData\\Local";
const LONG_PATH = `${"C:\\Users\\XXXX\\AppData\\Local\\reports\\".repeat(8)}quarterly`;

const request = (extra: Partial<FolderAccessRequest> = {}): FolderAccessRequest => ({
  botId: "kiwi",
  botName: "Kiwi",
  threadId: "t1",
  requestId: "folder-1",
  access: "read",
  reason: "Read reports",
  path: PATH,
  ...extra,
});

const card = (extra: Partial<OptionCardData> = {}, access: Partial<FolderAccessRequest> = {}): OptionCardData => ({
  title: "Folder",
  subtitle: "Read only",
  options: ["Allow", "Deny"],
  requestId: "folder-1",
  ...extra,
  folderAccess: request({ ...extra.folderAccess, ...access }),
});

const view = (data: OptionCardData, interactive = false) =>
  renderToStaticMarkup(createElement(FolderAccessCard, { card: data, interactive }));

function expectAskCardShell(markup: string) {
  expect(markup).toContain('data-look="ask-card"');
  expect(markup).toContain('role="group"');
  expect(markup).toContain("rounded-[18px]");
  expect(markup).toContain("bg-composer");
  expect(markup).toContain("ring-[0.5px]");
  expect(markup).toContain("ring-ink/10");
  expect(markup).toContain("max-w-[560px]");
  expect(markup).toContain("w-full");
  expect(markup).not.toContain("data-tone=");
}

function expectNoActions(markup: string) {
  expect(markup).not.toContain(t("folderAccess.allow"));
  expect(markup).not.toContain(t("common.cancel"));
}

beforeEach(() => {
  vi.stubGlobal("window", {});
  setLocale("en");
});

afterEach(() => {
  vi.unstubAllGlobals();
  setLocale("en");
});

describe("settled folder access results", () => {
  it("renders allowed, denied, and ended results in the AskCard shell, with the path and no Allow or Cancel", () => {
    for (const locale of ["en", "zh"] as const) {
      setLocale(locale);
      const allowed = view(card({}, { result: "allowed" }));
      expectAskCardShell(allowed);
      expect(allowed).toContain(t("folderAccess.allowed"));
      expect(allowed).toContain(PATH);
      expect(allowed).toContain(`aria-label="${t("folderAccess.path")}"`);
      expect(allowed).toContain("font-mono");
      expect(allowed).toContain("[overflow-wrap:anywhere]");
      expect(allowed).not.toContain("<button");
      expectNoActions(allowed);
      expect(allowed).not.toContain(t("folderAccess.denied"));
      expect(allowed).not.toContain(t("folderAccess.expired"));

      const denied = view(card({}, { result: "denied" }), true);
      expectAskCardShell(denied);
      expect(denied).toContain(t("folderAccess.denied"));
      expect(denied).toContain(PATH);
      expect(denied).not.toContain("<button");
      expectNoActions(denied);
      expect(denied).not.toContain(t("folderAccess.allowed"));

      for (const flag of ["expired", "dismissed", "stopped"] as const) {
        const ended = view(card({ [flag]: true }, { result: "allowed" }));
        expectAskCardShell(ended);
        expect(ended).toContain(t("folderAccess.expired"));
        expect(ended).toContain(PATH);
        expect(ended).not.toContain(t("folderAccess.allowed"));
        expect(ended).not.toContain("<button");
        expectNoActions(ended);
      }
    }
  });

  it("keeps allowed and denied when the answer is stored on the card before a folder result", () => {
    expect(view(card({ answered: "allow" }, { result: undefined }))).toContain(t("folderAccess.allowed"));
    expect(view(card({ answered: "deny" }, { result: undefined }))).toContain(t("folderAccess.denied"));
    expect(view(card({ answered: "allow" }, { result: undefined }))).not.toContain("<button");
  });

  it("wraps a long path in the existing detail block without Allow or Cancel", () => {
    const markup = view(card({}, { path: LONG_PATH, result: "allowed" }));
    expectAskCardShell(markup);
    expect(markup).toContain(LONG_PATH);
    expect(markup).toContain("[overflow-wrap:anywhere]");
    expect(markup).toContain("whitespace-pre-wrap");
    expect(markup).toContain("line-clamp-3");
    expect(markup).toContain(t("ask.detail.more"));
    expectNoActions(markup);
  });

  it("leaves an unhandled transcript line as plain text and the pending card able to allow or cancel", () => {
    const transcript = view(card());
    expect(transcript).not.toContain("rounded-[18px]");
    expect(transcript).not.toContain("bg-composer");
    expect(transcript).toContain(t("folderAccess.requestTitle", { name: "Kiwi" }));
    expect(transcript).toContain(PATH);
    expect(transcript).not.toContain("<button");

    const pending = view(card(), true);
    expectAskCardShell(pending);
    expect(pending).toContain(t("folderAccess.requestTitle", { name: "Kiwi" }));
    expect(pending).toContain(t("folderAccess.allow"));
    expect(pending).toContain(t("common.cancel"));
    expect(pending).toContain(`aria-label="${t("folderAccess.path")}"`);
    expect(pending).not.toContain(t("folderAccess.allowed"));
  });
});
