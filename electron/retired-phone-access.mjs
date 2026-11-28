export const PHONE_ACCESS_RETIRED = "AI Bot 已下线手机配对和远程设备接入。";

export function retiredPhoneState() {
  return {
    enabled: false,
    keepAwake: false,
    routes: { wifi: { on: false }, relay: { on: false }, https: { on: false } },
    notices: [],
    devices: [],
    connectedDeviceIds: [],
    pairing: null,
    managedConnection: { status: "unconfigured", configured: false, ready: false },
    relayToken: null,
  };
}

export function installRetiredPhoneAccess({ ipcMain, localOnly }) {
  const handle = (channel, handler) => ipcMain.handle(channel, localOnly(channel, handler));
  handle("companion:state", retiredPhoneState);
  handle("companion-account:state", () => ({ available: false, status: "signed-out", message: PHONE_ACCESS_RETIRED }));
  for (const channel of [
    "companion:start", "companion:stop", "companion:keep-awake", "companion:route", "companion:notice-dismiss",
    "companion:pairing", "companion:cloud-desktop", "companion:browser-control", "companion:revoke", "companion:pairing-renew", "companion:routes",
    "companion-account:request-code", "companion-account:verify-code", "companion-account:retry", "companion-account:prepare", "companion-account:sign-out",
  ]) handle(channel, () => { throw new Error(PHONE_ACCESS_RETIRED); });
}
