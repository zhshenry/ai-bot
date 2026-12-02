
const DESKTOP_PLATFORMS = new Set(["win32"]);
const UNAVAILABLE_LOCAL_STATUSES = new Set(["disabled", "checking", "starting", "error", "stopped", "unavailable"]);

function normalizedPlatform(platform) {
  return DESKTOP_PLATFORMS.has(platform) ? platform : "other";
}

function nativeDesktopActions(platform) {
  return Object.freeze({
    windowsSpeech: normalizedPlatform(platform) === "win32",
  });
}

/** Computer control's helper is gone, or the system refused to run it: access denied (os error 5), or Windows Security
 * found it unsafe (os error 225, ERROR_VIRUS_INFECTED). */
function driverBlocked(reason) {
  return /binary not found|is missing|ENOENT|EPERM|EACCES|os error (?:2|5|225)\b|access is denied|virus/i.test(String(reason ?? ""));
}

function localComputerReady(platform, connection) {
  const validLegacyConnection = connection &&
    (!Object.hasOwn(connection, "status") || connection.status === "ready") &&
    typeof connection.socketPath === "string" && connection.socketPath.length > 0 &&
    typeof connection.mcpCommand === "string" && connection.mcpCommand.trim().length > 0 &&
    Array.isArray(connection.mcpArgs) && connection.mcpArgs[0] === "mcp" &&
    connection.mcpArgs.every((arg) => typeof arg === "string") &&
    connection.mcpEnv && typeof connection.mcpEnv === "object" && !Array.isArray(connection.mcpEnv) &&
    Object.values(connection.mcpEnv).every((value) => typeof value === "string");

  return platform === "win32" && Boolean(validLegacyConnection && connection.mode === "embedded");
}

function desktopCapabilities({
  platform = process.platform,
  packaged = false,
  localConnection = null,
  homeDir = require("node:os").homedir(),
  // A remote server's page: this computer's screen, voice and local control are never on offer.
  remote = false,
} = {}) {
  const hostPlatform = normalizedPlatform(platform);
  const hostSession = "unknown";
  const localAvailable = localComputerReady(hostPlatform, localConnection);
  const localStatus = localAvailable ? "ready" :
    UNAVAILABLE_LOCAL_STATUSES.has(localConnection?.status) ? localConnection.status : "unavailable";
  const screenPreview = { available: false, interaction: "none", reasonCode: "unsupported-platform" };
  const isWindows = hostPlatform === "win32";
  const dictation = {
    available: isWindows,
    engine: isWindows ? "windows-speech" : "none",
    onDevice: isWindows,
  };
  if (!dictation.available) dictation.reasonCode = "unsupported-platform";
  const localComputer = {
    available: localAvailable,
    support: localAvailable ? "supported" : "unsupported",
    enabled: connectionEnabled(hostPlatform, localConnection),
    status: localStatus,
  };
  // Local-machine detail (driver, seat, diagnostics): a remote page must never receive these.
  if (!remote) {
    if (localConnection?.mode === "unavailable" && typeof localConnection.reason === "string" &&
        localConnection.reason.trim() && localConnection.reason.length <= 2_000) {
      localComputer.message = localConnection.reason.trim();
    }
    if (typeof localConnection?.message === "string") {
      localComputer.message = localConnection.message;
    }
    if (typeof localConnection?.driver?.path === "string") {
      localComputer.driverPath = localConnection.driver.path;
    }
    if (typeof localConnection?.driver?.version === "string") {
      localComputer.driverVersion = localConnection.driver.version;
    }
    if (typeof localConnection?.driver?.source === "string") {
      localComputer.driverSource = localConnection.driver.source;
    }
    if (typeof localConnection?.session === "string") {
      localComputer.session = localConnection.session;
    }
    if (typeof localConnection?.compositor === "string") {
      localComputer.compositor = localConnection.compositor;
    }
  }
  if (!localAvailable) {
    localComputer.reasonCode =
      localConnection?.reasonCode ??
      (hostPlatform === "win32"
        ? driverBlocked(localConnection?.reason) ? "cua-driver-blocked" : "cua-driver-unavailable"
        : "unsupported-platform");
  }


  if (remote) {
    const unavailable = { reasonCode: "remote-server" };
    Object.assign(screenPreview, { available: false, interaction: "none" }, unavailable);
    Object.assign(dictation, { available: false, engine: "none", onDevice: false }, unavailable);
    Object.assign(localComputer, {
      available: false,
      support: "unsupported",
      enabled: false,
      status: "unavailable",
      driverPath: "",
      driverVersion: "",
      driverSource: "",
      session: "",
      compositor: "",
      message: "",
    }, unavailable);
  }

  return {
    remote: Boolean(remote),
    host: {
      platform: hostPlatform,
      label: hostPlatform === "win32" ? "Windows" : "Desktop",
      session: hostSession,
      packaged: Boolean(packaged),
      // The sandboxed preload has no Node builtins; a remote page learns nothing about this computer's users.
      homeDir: remote ? "" : homeDir,
    },
    windowChrome:
      hostPlatform === "win32" ? "win-caption" : "native",
    screenPreview,
    dictation,
    localComputer,
  };
}

function connectionEnabled(platform, connection) {
  return localComputerReady(platform, connection);
}

module.exports = {
  connectionEnabled,
  desktopCapabilities,
  driverBlocked,
  localComputerReady,
  nativeDesktopActions,
};
