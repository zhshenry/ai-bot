// One initialized Electron SDK instance dedicated to one Bot meeting.
export function meetingGuest(control, { confId, nickName, corpTrustAppId, password = "" }) {
  if (![confId, nickName, corpTrustAppId].every(value => typeof value === "string" && value.trim())) throw new Error("Missing guest details");
  let state = "joining", accepted = false, on = false, identified = false;
  function update() {
    if (state === "joining" && accepted && on && identified) state = "joined";
  }
  control.setOnConfInfoNotifyCB(info => {
    if (state === "left" || state === "failed" || state === "unverified") return;
    if (info.confId !== confId) { state = "unverified"; return; }
    identified = true;
    update();
  });
  control.setOnConfStateChangedCB(info => {
    if (["left", "failed", "unverified"].includes(state)) return;
    if (info.state === 0 && (on || accepted || identified)) state = state === "joining" ? "unverified" : "left";
    if (info.state === 1) { on = true; update(); }
  });
  control.joinConfById({ confId, password, nickName, corpTrustAppId,
    isMicOn: false, isCameraOn: false, isSpeakerOff: true, isStopConflictConf: false,
  }, code => {
    if (state !== "joining") return;
    if (code !== 0) { state = on ? "unverified" : "failed"; return; }
    accepted = true;
    update();
  });
  return {
    status: () => state,
    expire() {
      if (state === "joining" || state === "leaving") state = "unverified";
    },
    leave() {
      if (state !== "joined") throw new Error("No verified guest");
      state = "leaving";
      try {
        control.leaveConf(code => { if (state === "leaving" && code !== 0) state = "unverified"; });
      } catch { state = "unverified"; }
    },
  };
}

// The host must subscribe to the SDK's initialization result before calling init.
export async function startGuest({ sdk, ready, control, signal }, initInfo, guest) {
  if (![initInfo.exePath, initInfo.logPath, initInfo.userDataPath, initInfo.appId].every(value => typeof value === "string" && value.trim())
    || !ready?.then) throw new Error("Missing SDK setup");
  signal.throwIfAborted();
  if (sdk.init({ ...initInfo, isSupportMultiAppLogin: true }) !== 0) throw new Error("SDK rejected initialization");
  const result = await new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    ready.then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
    if (signal.aborted) abort();
  });
  signal.throwIfAborted();
  if (result !== 0) throw new Error("SDK initialization failed");
  return meetingGuest(control(), guest);
}
