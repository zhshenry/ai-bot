let pausedAt;
let reported = false;
const now = Date.now;
const timeout = globalThis.setTimeout;
Date.now = () => pausedAt ?? now();
globalThis.setTimeout = function (...args) {
  if (pausedAt !== undefined && !reported && new Error().stack?.includes("computer-gate-answers.ts")) {
    reported = true;
    process.send?.({ clock: "waiting" });
  }
  return timeout(...args);
};
process.on("message", message => {
  if (message?.clock === "pause") { pausedAt = now(); reported = false; }
  else if (message?.clock === "resume") pausedAt = undefined;
  else return;
  process.send?.({ clock: message.clock });
});
