// Whether this computer's apps and screen can be lent to the person's own Clouds now and, when they can't, why and the
// one fix. Read from computer control's own state: reading it never starts or asks anything.
import capabilitiesModule from "./capabilities.cjs";
import { sharedCuaConnection } from "./shared-cua-connection.mjs";

const { driverBlocked, localComputerReady } = capabilitiesModule;

/** A Linux session computer control refuses to drive (Wayland, no desktop, a driver that failed its check). */
const LINUX_UNSUPPORTED = new Set(["linux-wayland-seat-safety-blocked", "headless-session", "unsupported-platform", "bundled-driver-invalid"]);


export function screenStatus({ platform = process.platform, connection = null, remote = false } = {}) {
  if (remote) return off("unsupported", null);
  if (sharedCuaConnection(connection) !== null && localComputerReady(platform, connection)) return { ready: true, lent: true, reason: null, fix: null };

  if (platform === "linux") {
    if (connection?.status === "disabled" || connection?.reasonCode === "opt-in-required") return off("off", "start");
    if (connection?.status === "checking" || connection?.status === "starting") return off("starting", null);
    if (LINUX_UNSUPPORTED.has(connection?.reasonCode)) return off("unsupported", null, connection?.message);
    return off("not-running", "start");
  }
  if (platform !== "win32") return off("unsupported", null);
  if (!connection || connection.reason === "not-started") return off("starting", null);
  return driverBlocked(connection.reason) ? off("blocked", "start") : off("not-running", "start");
}

function off(reason, fix, message) {
  return { ready: false, lent: false, reason, fix, ...(typeof message === "string" && message.trim() ? { message: message.trim().slice(0, 300) } : {}) };
}
