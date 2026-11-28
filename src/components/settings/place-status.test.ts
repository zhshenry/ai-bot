import { beforeEach, describe, expect, it } from "vitest";
import { productName } from "@/lib/brand";
import { setLocale } from "@/lib/i18n";
import en from "@/locales/en.json";
import { cliStatus, privateDesktopStatus, screenControlHere, screenControlStatus, type PrivateDesktopStatus } from "./place-status";

beforeEach(() => setLocale("en"));

const windows = (localComputer: object) => ({
  host: { platform: "win32", label: "Windows" },
  localComputer: { available: false, enabled: false, status: "unavailable", ...localComputer },
}) as DesktopCapabilities;
const desktop = (status: Partial<PrivateDesktopStatus>): Parameters<typeof privateDesktopStatus>[0] => ({
  state: "known",
  status: { runtime: null, daemonUp: false, image: false, ready: false, problem: null, mode: "shared", ...status },
});
const said = (key: keyof typeof en) => en[key].replaceAll("{app}", productName());

describe("the Status rows on This computer", () => {
  it("counts the CLIs whose program and configuration were found, without calling them ready", () => {
    expect(cliStatus(true, 3, 7, true)).toEqual({ tone: "success", text: "3 of 7 detected" });
    expect(cliStatus(true, 0, 7, true), "programs found, no configuration").toEqual({ tone: "warning", text: en["nativeCli.notConfigured"] });
    expect(cliStatus(true, 0, 7, false), "no program found").toEqual({ tone: "warning", text: en["nativeCli.notFound"] });
    expect(cliStatus(true, 0, 0, false), "nothing listed yet").toEqual({ tone: null, text: en["nativeCli.checking"] });
    expect(cliStatus(false, 3, 7, true)).toEqual({ tone: null, text: en["settings.glance.aiAdmin"] });
  });

  it("names the private desktop's missing step in the words the Desktops page uses", () => {
    expect(privateDesktopStatus({ state: "checking" })).toEqual({ tone: null, text: en["common.checking"] });
    expect(privateDesktopStatus({ state: "failed" })).toEqual({ tone: null, text: en["vm.main.statusUnavailable"] });
    expect(privateDesktopStatus(desktop({ problem: "Install a supported container runtime first" })), "no container app").toEqual({
      tone: null, text: en["settings.ai.notSetUp"], detail: en["computer.problem.noRuntime"],
    });
    expect(privateDesktopStatus(desktop({ runtime: "podman", problem: "Start podman first" })), "installed, not running").toEqual({
      tone: null, text: en["settings.desktops.needsSetup"], detail: "Start podman first",
    });
    expect(privateDesktopStatus(desktop({ runtime: "podman", daemonUp: true, image: false, problem: "Create the Local VM" })).detail)
      .toBe(en["computer.problem.createVm"]);
    expect(privateDesktopStatus(desktop({ runtime: "podman" })).detail, "no step named").toBe(en["vm.main.notReady"]);
    expect(privateDesktopStatus(desktop({ runtime: "podman", daemonUp: true, image: true, ready: true })))
      .toEqual({ tone: "success", text: en["vm.main.ready"] });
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
    expect(cliStatus(true, 3, 7, true).text).toBe("3 / 7 已检测到");
    expect(privateDesktopStatus(desktop({ problem: "Install a supported container runtime first" })))
      .toEqual({ tone: null, text: "未设置", detail: "请先安装受支持的容器运行时" });
    expect(privateDesktopStatus(desktop({ runtime: "podman", daemonUp: true, image: true, ready: true })).text).toBe("就绪");
    const stopped = screenControlStatus(windows({ reasonCode: "cua-driver-unavailable" }), true);
    expect(stopped.text).toBe("未运行");
    expect(stopped.detail).toContain(`请重启 ${productName()}`);
    expect(stopped.detail).toContain("「设置 → 这个应用 → 帮助」");
  });
});
