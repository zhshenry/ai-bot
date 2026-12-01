import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PairPage, TeamLeftPage } from "./PairPage";
import { setLocale, t } from "../lib/i18n";

const inputs = [null, "ABCD-EFGH-JK23", "123456", `aibot_sess_${"a".repeat(43)}`, '<script>alert("fixture")</script>'];
const fetch = vi.fn(), navigate = vi.fn(), connect = vi.fn();
beforeEach(() => {
  setLocale("en");
  fetch.mockReset(); navigate.mockReset(); connect.mockReset();
  vi.stubGlobal("fetch", fetch);
  vi.stubGlobal("location", { replace: navigate, assign: navigate });
});
afterEach(() => { vi.unstubAllGlobals(); setLocale("en"); });

it.each(inputs)("keeps the retired pairing entry inert for code %s in a browser and desktop", (initialCode) => {
  for (const desktop of [false, true]) {
    vi.stubGlobal("window", desktop ? { ogb: { workspaces: { add: connect } } } : {});
    const markup = renderToStaticMarkup(createElement(PairPage, { initialCode, initialEmail: "fixture@example.test", reason: "Expired fixture session" }));
    expect(markup).toContain('data-pairing-pending=""');
    expect(markup).toContain('role="status"');
    expect(markup).not.toMatch(/<(input|form|button|a)\b/);
    expect(markup).not.toContain("fixture@example.test");
    if (initialCode) expect(markup).not.toContain(initialCode);
    expect(fetch).not.toHaveBeenCalled();
    expect(connect).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  }
});

it.each(["en", "zh"])("shows the current product's retirement notice in %s", (locale) => {
  setLocale(locale);
  const markup = renderToStaticMarkup(createElement(PairPage, { initialCode: null }));
  expect(markup).toContain(t("devicesPage.pairing.pending"));
  expect(markup).toContain(t("devicesPage.pairing.pendingLine"));
  expect(markup).not.toMatch(/MausBot|OpenMausBot|openmausbot\./);
});

it.each(["https://fixture.example/team", "http://evil.example", "javascript:alert(1)", "https://user:secret@fixture.example/#token=fixture"])("never follows a remembered pairing return destination %s", (target) => {
  vi.stubGlobal("localStorage", { getItem: () => target });
  const markup = renderToStaticMarkup(createElement(PairPage, { initialCode: "ABCD-EFGH-JK23" }));
  expect(markup).not.toContain(target);
  expect(markup).not.toMatch(/<a\b|href=/);
  expect(navigate).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
});

it("keeps the team departure notice without a sign-in action", () => {
  const markup = renderToStaticMarkup(createElement(TeamLeftPage, { team: "Acme" }));
  expect(markup).toContain("You&#x27;re no longer in Acme.");
  expect(markup).not.toMatch(/<(input|form|button|a)\b/);
});

it("escapes a team name and uses the current product when the team is unknown", () => {
  const markup = renderToStaticMarkup(createElement(TeamLeftPage, { team: '<script>alert("fixture")</script>' }));
  expect(markup).toContain("&lt;script&gt;");
  expect(markup).not.toContain("<script>");
  expect(renderToStaticMarkup(createElement(TeamLeftPage, { team: null }))).toContain("AI Bot");
});
