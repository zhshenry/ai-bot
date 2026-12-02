import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const {
  desktopCapabilities,
  localComputerReady,
  nativeDesktopActions,
} = require("./capabilities.cjs");
const readyConnection = (mode = "embedded") => ({
  mode, socketPath: "/fixture/cua.sock", mcpCommand: "/fixture/cua-driver", mcpArgs: ["mcp"], mcpEnv: {},
});

describe("desktop capabilities", () => {
  it("only advertises Windows speech on Windows and no retired Apple action", () => {
    for (const platform of ["linux", "darwin", "freebsd", "other"]) {
      expect(nativeDesktopActions(platform)).toEqual({ windowsSpeech: false });
    }
    expect(nativeDesktopActions("win32")).toEqual({ windowsSpeech: true });
  });

  it("does not label an incomplete connection ready even when its status claims ready", () => {
    const localComputer = desktopCapabilities({
      platform: "win32",
      localConnection: { mode: "embedded", status: "ready", enabled: true },
    }).localComputer;
    expect(localComputer).toMatchObject({ available: false, enabled: false, status: "unavailable" });
  });

  it.each(["unavailable", null, {}])("rejects a complete connection with contradictory status %s", (status) => {
    const localComputer = desktopCapabilities({
      platform: "win32",
      localConnection: { ...readyConnection(), status },
    }).localComputer;
    expect(localComputer).toMatchObject({ available: false, enabled: false, status: "unavailable" });
  });

  it("reports the renderer-caption window chrome on Windows", () => {
    const capabilities = desktopCapabilities({
      platform: "win32",
      env: { DISPLAY: ":0" },
      localConnection: readyConnection(),
    });

    expect(capabilities.windowChrome).toBe("win-caption");
    expect(capabilities).not.toHaveProperty("windowFrame");
  });

  it("keeps the platform's chrome when an older caller supplies the retired frame choice", () => {
    expect(desktopCapabilities({ platform: "win32", frame: false })).toMatchObject({ windowChrome: "win-caption" });
    expect(desktopCapabilities({ platform: "linux", frame: false })).toMatchObject({ windowChrome: "native" });
  });

  it("offers Windows local control once the driver is connected", () => {
    const capabilities = desktopCapabilities({
      platform: "win32",
      packaged: true,
      localConnection: readyConnection(),
    });

    expect(capabilities).toMatchObject({
      host: { platform: "win32", label: "Windows", packaged: true },
      localComputer: { available: true, support: "supported", enabled: true, status: "ready" },
    });
  });

  it.each(["unavailable", "standalone"])("keeps Windows local control closed for %s", (mode) => {
    const capabilities = desktopCapabilities({
      platform: "win32",
      packaged: true,
      localConnection: { mode, reason: "no owned driver" },
    });

    expect(capabilities.localComputer).toMatchObject({
      available: false,
      support: "unsupported",
      enabled: false,
      status: "unavailable",
    });
  });

  it("tells a PC whose screen control was blocked from one that only stopped, never that Windows is unsupported", () => {
    const reasonOf = (reason) => desktopCapabilities({ platform: "win32", packaged: true, localConnection: { mode: "unavailable", reason } }).localComputer.reasonCode;
    expect(reasonOf("embedded host failed: Spawn: reason Access is denied. (os error 5)")).toBe("cua-driver-blocked");
    expect(reasonOf("embedded host failed: Spawn: reason Operation did not complete successfully because the file contains a virus or potentially unwanted software. (os error 225)")).toBe("cua-driver-blocked");
    expect(reasonOf("cua-driver binary not found")).toBe("cua-driver-blocked");
    expect(reasonOf("embedded host failed: StartupTimeout: timeoutMs 10000")).toBe("cua-driver-unavailable");
    expect(reasonOf("desktop-host-stopped")).toBe("cua-driver-unavailable");
  });

  it.each([
    ["win32", { available: true, engine: "windows-speech", onDevice: true }],
  ])("listens on %s, but not from a server's page", (platform, dictation) => {
    expect(desktopCapabilities({ platform, env: { DISPLAY: ":0" } }).dictation).toEqual(dictation);
    expect(desktopCapabilities({ platform, remote: true }).dictation).toEqual({
      available: false,
      engine: "none",
      onDevice: false,
      reasonCode: "remote-server",
    });
  });

  it.each(["freebsd"])("fails closed on %s", (platform) => {
    const capabilities = desktopCapabilities({
      platform,
      env: { DISPLAY: ":0" },
      localConnection: { mode: "embedded" },
    });

    expect(capabilities.windowChrome).toBe("native");
    expect(capabilities.screenPreview.available).toBe(false);
    expect(capabilities.dictation.available).toBe(false);
    expect(capabilities.localComputer).toMatchObject({
      available: false,
      support: "unsupported",
      reasonCode: "unsupported-platform",
    });
  });

  it("never treats an embedded-looking Linux connection as local control", () => {
    expect(localComputerReady("linux", { mode: "embedded" })).toBe(false);
    expect(localComputerReady("win32", { mode: "unavailable" })).toBe(false);
    expect(localComputerReady("win32", readyConnection("standalone"))).toBe(false);
    expect(localComputerReady("win32", readyConnection())).toBe(true);
    expect(localComputerReady("win32", { mode: "embedded" })).toBe(false);
    expect(localComputerReady("win32", { ...readyConnection(), mcpArgs: [] })).toBe(false);
    expect(localComputerReady("win32", { ...readyConnection(), mcpArgs: ["other"] })).toBe(false);
  });

  it("rejects even a forged ready Wayland contract until its real-seat gate is lifted", () => {
    const connection = {
      schemaVersion: 1,
      mode: "linux-wayland-gnome-supervised",
      platform: "linux",
      session: "wayland",
      compositor: "gnome-mutter",
      enabled: true,
      status: "ready",
    };
    expect(localComputerReady("linux", connection)).toBe(false);
    expect(localComputerReady("linux", { ...connection, compositor: undefined })).toBe(false);
    expect(localComputerReady("linux", { ...connection, session: "x11" })).toBe(false);
    expect(
      desktopCapabilities({
        platform: "linux",
        env: { XDG_SESSION_TYPE: "wayland", WAYLAND_DISPLAY: "wayland-0" },
        localConnection: connection,
      }).localComputer,
    ).toMatchObject({
      available: false,
      support: "unsupported",
      session: "wayland",
      compositor: "gnome-mutter",
    });
  });
});

it("never revives Linux local control or speech from a saved descriptor", () => {
  const caps = desktopCapabilities({ platform: "linux", env: { DISPLAY: ":0", XDG_SESSION_TYPE: "x11" }, localConnection: { ...readyConnection(), platform: "linux", enabled: true, status: "ready" } });
  expect(caps.localComputer).toMatchObject({ available: false, enabled: false, support: "unsupported" });
  expect(caps.dictation).toMatchObject({ available: false, engine: "none" });
  expect(caps.screenPreview).toMatchObject({ available: false });
});
