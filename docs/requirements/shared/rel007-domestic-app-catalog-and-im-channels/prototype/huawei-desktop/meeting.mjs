// One initialized Electron SDK instance dedicated to one Bot meeting.
export function meetingGuest(control, { confId, nickName, corpTrustAppId, password = "" }) {
  if (![confId, nickName, corpTrustAppId].every(value => typeof value === "string" && value.trim())) throw new Error("Missing guest details");
  let state = "joining", accepted = false, on = false, identified = false;
  function update() {
    if (state === "joining" && accepted && on && identified) state = "joined";
  }
  control.setOnConfInfoNotifyCB(info => {
    if (state === "left" || state === "failed") return;
    if (info.confId !== confId) { state = "unverified"; return; }
    identified = true;
    update();
  });
  control.setOnConfStateChangedCB(info => {
    if (info.state === 0 && on && state !== "unverified") state = identified ? "left" : "unverified";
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
    leave() {
      if (state !== "joined") throw new Error("No verified guest");
      state = "leaving";
      control.leaveConf(code => { if (state === "leaving" && code !== 0) state = "unverified"; });
    },
  };
}
