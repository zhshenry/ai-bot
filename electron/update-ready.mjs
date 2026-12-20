const unknown = () => ({ tasks: [{ id: "unknown", kind: "unknown" }] });

export function updateReady({ prepare, checkWork, publish, failed }) {
  let controller;
  let poll;
  let restart;
  let tasks;
  let locked;

  function discard() {
    clearTimeout(poll);
    controller?.abort();
    controller = undefined;
    restart = undefined;
    tasks = undefined;
    locked?.();
    locked = undefined;
  }

  async function inspect(signal) {
    const result = await checkWork(false).catch(unknown);
    if (signal.aborted || locked) return;
    if (JSON.stringify(tasks) !== JSON.stringify(result.tasks)) {
      tasks = result.tasks;
      publish({ tasks });
    }
    poll = setTimeout(() => void inspect(signal), 3000);
    poll.unref?.();
  }

  async function begin(info, ready) {
    discard();
    const { signal } = controller = new AbortController();
    if (prepare && info?.aiBotStage === 1) {
      publish({ status: "preparing", version: info.version, percent: undefined });
      const fail = error => { if (!signal.aborted) failed(error); };
      try {
        const commit = await prepare(info, signal, fail);
        if (signal.aborted) return;
        restart = commit;
      } catch (error) { fail(error); return; }
    }
    ready({ prepared: Boolean(restart), tasks: [{ id: "checking", kind: "checking" }] });
    void inspect(signal);
  }

  async function install(legacy, blocked) {
    const { signal } = controller;
    clearTimeout(poll);
    locked = () => {};
    const result = await checkWork(true).catch(unknown);
    if (signal.aborted) { result.release?.(); return false; }
    if (result.installBlocked || result.tasks.length) {
      locked = undefined;
      tasks = result.tasks;
      blocked(tasks);
      void inspect(signal);
      return false;
    }
    locked = result.release;
    try {
      if (restart) await restart();
      else legacy();
      return true;
    } catch (error) { failed(error); return false; }
  }

  return { begin, discard, install, active: () => Boolean(controller), blocked: () => tasks?.length !== 0 };
}
