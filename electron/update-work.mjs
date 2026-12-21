import { randomUUID } from "node:crypto";

export async function checkUpdateWork(server, busy, lock, directory) {
  const child = server();
  if (busy()) return Promise.resolve({ tasks: [{ id: "desktop", kind: "desktop" }] });
  if (!child) return Promise.reject(new Error("Local service unavailable"));
  const id = randomUUID();
  const send = action => child.postMessage({ type: "ai-bot:update-work", action, id });
  const release = () => {
    try { if (child === server()) send("release"); }
    catch { /* The child also expires its own admission lock. */ }
  };
  const result = await new Promise((resolve, reject) => {
    const timer = setTimeout(failed, lock ? 15000 : 5000);
    function finish() {
      clearTimeout(timer);
      child.off("message", received);
      child.off("exit", failed);
    }
    function failed() {
      finish();
      reject(new Error("Unable to confirm active tasks"));
      if (lock) release();
    }
    function received(message) {
      if (message?.type !== "ai-bot:update-work-result" || message.id !== id) return;
      if (server() !== child || !Array.isArray(message.tasks) || (lock && !message.tasks.length && !message.locked)) return failed();
      finish();
      if (busy()) {
        if (lock) release();
        resolve({ tasks: [{ id: "desktop", kind: "desktop" }] });
      } else resolve({ tasks: message.tasks, release: message.locked ? release : undefined });
    }
    child.on("message", received);
    child.once("exit", failed);
    try { send(lock ? "lock" : "inspect"); } catch { failed(); }
  });
  if (!lock || result.tasks.length || !directory) return result;

  let resume;
  const rollback = () => {
    release();
    resume?.();
  };
  let block;
  try {
    resume = await directory.pause();
    block = await directory.check();
    if (!block && server() === child && !busy()) return { tasks: [], release: rollback };
  } catch (error) {
    rollback();
    throw error;
  }
  rollback();
  if (!block) return { tasks: [{ id: "desktop", kind: "desktop" }] };
  await directory.notify(block);
  return { tasks: [], installBlocked: true };
}
