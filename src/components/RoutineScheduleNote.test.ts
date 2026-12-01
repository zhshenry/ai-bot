import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RoutineScheduleNote, schedulePlace } from "./RoutineScheduleNote";

const fixture = vi.hoisted(() => ({ cloudHome: false, desktop: false }));
vi.mock("@/state/store-select", () => ({ useStoreSelector: (select: (state: unknown) => unknown) => select({ config: { cloudHome: fixture.cloudHome } }) }));
vi.mock("./onboarding/WelcomeGate", () => ({ localDesktopPage: () => fixture.desktop }));

afterEach(() => vi.unstubAllGlobals());

describe("where a routine runs", () => {
  it("distinguishes an existing Cloud, a server and this computer", () => {
    expect(schedulePlace({ cloudHome: true, local: false })).toEqual({ kind: "cloud" });
    expect(schedulePlace({ cloudHome: false, local: false })).toEqual({ kind: "server" });
    expect(schedulePlace({ cloudHome: false, local: true })).toEqual({ kind: "local", next: null });
  });

  it("explains the local desktop schedule and missed runs with no purchase or navigation action", () => {
    fixture.cloudHome = false;
    fixture.desktop = true;
    vi.stubGlobal("window", { ogb: {} });
    const html = renderToStaticMarkup(createElement(RoutineScheduleNote));
    expect(html).toContain('data-routine-schedule-note="local"');
    expect(html).toContain("Runs while AI Bot is open on this computer");
    expect(html).toContain("missed by less than 12 hours");
    expect(html).not.toMatch(/<button|<a\s/);
  });

  it("describes a remote desktop client as a server and an existing Cloud as cloud", () => {
    fixture.cloudHome = false;
    fixture.desktop = true;
    vi.stubGlobal("window", { ogb: { remoteClient: { active: true } } });
    expect(renderToStaticMarkup(createElement(RoutineScheduleNote))).toContain('data-routine-schedule-note="server"');
    fixture.cloudHome = true;
    expect(renderToStaticMarkup(createElement(RoutineScheduleNote))).toContain('data-routine-schedule-note="cloud"');
  });
});
