type Task = { id: string; name?: string; color?: string; kind: "turn" | "routine" | "computer" | "call" | "maintenance" | "room" | "handoff" };
type Port = {
  on(event: "message", listener: (event: { data?: object }) => void): void;
  postMessage(message: object): void;
};

export function updateTasks(
  bots: readonly { id: string; name: string; color: string }[],
  work: {
    turn(id: string): boolean;
    computer(id: string): boolean;
    routine(id: string): boolean;
    room: boolean;
    handoff: boolean;
    call: boolean;
    maintenance: boolean;
  },
): Task[] {
  const tasks: Task[] = [];
  for (const { id, name, color } of bots) {
    const kind = work.computer(id) ? "computer" : work.routine(id) ? "routine" : work.turn(id) ? "turn" : null;
    if (kind) tasks.push({ id, name, color, kind });
  }
  if (work.handoff && !tasks.length && !work.room) tasks.push({ id: "handoff", kind: "handoff" });
  for (const kind of ["room", "call", "maintenance"] as const) {
    if (work[kind]) tasks.push({ id: kind, kind });
  }
  return tasks;
}

export function registerUpdateWork(port: Port, tasks: () => Task[], exclusive: (work: () => Promise<void>) => Promise<void>) {
  let hold: { id: string; release(): void } | undefined;
  port.on("message", ({ data }) => {
    if (!data || !("type" in data) || data.type !== "ai-bot:update-work" || !("id" in data) || typeof data.id !== "string" || !("action" in data)) return;
    const { id, action } = data;
    if (action === "release") {
      if (hold?.id === id) hold.release();
      return;
    }
    const reply = (rows: Task[], locked = false) => port.postMessage({ type: "ai-bot:update-work-result", id, tasks: rows, locked });
    const rows = tasks();
    if (action !== "lock" || rows.length) return reply(rows);
    // Only the private Electron parent can hold admission. A lost handoff must not freeze the workspace.
    let release!: () => void;
    const released = new Promise<void>(resolve => { release = resolve; });
    if (hold) return reply([{ id: "maintenance", kind: "maintenance" }]);
    hold = { id, release };
    const timeout = setTimeout(release, 60_000);
    void exclusive(async () => {
      reply([], true);
      await released;
    }).catch(() => reply([{ id: "maintenance", kind: "maintenance" }])).finally(() => {
      clearTimeout(timeout);
      hold = undefined;
    });
  });
}
