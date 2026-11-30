import { beforeEach, describe, expect, it } from "vitest";
import { productName } from "@/lib/brand";
import { setLocale } from "@/lib/i18n";
import en from "@/locales/en.json";
import { cliStatus, screenControlHere, screenControlStatus } from "./place-status";

beforeEach(() => setLocale("en"));

const windows = (localComputer: object) => ({
  host: { platform: "win32", label: "Windows" },
  localComputer: { available: false, enabled: false, status: "unavailable", ...localComputer },
}) as DesktopCapabilities;
const said = (key: keyof typeof en) => en[key].replaceAll("{app}", productName());

describe("the Status rows on This computer", () => {
  it("counts the CLIs whose program and configuration were found, without calling them ready", () => {
    expect(cliStatus(true, 3, 11, true)).toEqual({ tone: "success", text: "3 / 11 programs detected" });
    expect(cliStatus(true, 0, 7, true), "programs found, no configuration").toEqual({ tone: "warning", text: en["nativeCli.notConfigured"] });
    expect(cliStatus(true, 0, 7, false), "no program found").toEqual({ tone: "warning", text: en["nativeCli.noPrograms"] });
    expect(cliStatus(true, 0, 0, false), "nothing listed yet").toEqual({ tone: null, text: en["nativeCli.checking"] });
    expect(cliStatus(false, 3, 7, true)).toEqual({ tone: null, text: en["settings.glance.aiAdmin"] });
  });

  it("says whether screen control runs, and what to do when it doesn't", () => {
    expect(screenControlStatus(windows({}), false)).toEqual({ tone: null, text: en["common.checking"] });
    expect(screenControlStatus(windows({ available: true }), true)).toEqual({ tone: "success", text: en["settings.glance.screenRunning"] });
    expect(screenControlStatus(windows({ reasonCode: "cua-driver-blocked" }), true)).toEqual({
      tone: "warning", text: en["settings.glance.screenStopped"], detail: said("computer.windows.blocked"),
    });
    expect(screenControlStatus(windows({ reasonCode: "cua-driver-unavailable" }), true).detail).toBe(said("computer.problem.localWindows"));
  });

  it("offers screen control only where a bot can be given the screen", () => {
    expect(screenControlHere(windows({}))).toBe(true);
    expect(screenControlHere({ host: { platform: "other" }, localComputer: { reasonCode: "desktop-app-required" } } as DesktopCapabilities)).toBe(false);
    expect(screenControlHere(windows({ reasonCode: "remote-server" }))).toBe(false);
    expect(screenControlHere({ host: { platform: "win32" } } as DesktopCapabilities), "nothing said about this computer's control").toBe(false);
    expect(screenControlHere({} as DesktopCapabilities)).toBe(false);
  });

  it("reads the same states in Chinese", () => {
    setLocale("zh");
    expect(cliStatus(true, 3, 11, true).text).toBe("3 / 11 款已检测到程序");
    const stopped = screenControlStatus(windows({ reasonCode: "cua-driver-unavailable" }), true);
    expect(stopped.text).toBe("未运行");
    expect(stopped.detail).toContain(`请重启 ${productName()}`);
    expect(stopped.detail).toContain("设置 → 关于");
  });
});
