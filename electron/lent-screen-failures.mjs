// Plain sentences for a lent screen that cannot work, with the fix the person can make on this computer. They reach
// the bot through the server and this computer's lending activity, so they name no path.
import capabilitiesModule from "./capabilities.cjs";
import nativeText from "./native-text.cjs";

const { driverBlocked } = capabilitiesModule;

export const SCREEN_LOCKED =
  "This computer's screen is locked, so its apps and screen cannot be seen or used. Unlock it and keep it unlocked while the bot works, then try again.";

export function helperMissing(platform = process.platform, t = nativeText.englishText.t) {
  return platform === "win32"
    ? t("native.screen.windowsHelperBlocked")
    : "Computer control could not start on this computer: its helper, cua-driver, is missing or blocked. Reinstall AI Bot, then restart it.";
}

/** `reason` is the desktop's own cua start-up failure, which never crosses to the server as written. */
export function cuaUnavailable(reason, platform = process.platform, t = nativeText.englishText.t) {
  const why = String(reason ?? "");
  if (driverBlocked(why)) return helperMissing(platform, t);

  return "Computer control is not running on this computer. Open AI Bot on it, check that computer control is on in Settings, then try again.";
}
