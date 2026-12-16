export function fixtureBotDefaults(mode: "product" | "ask" | "full") {
  return { profile: mode === "product" ? {} : { approvalMode: mode } };
}

export async function fixtureReady(url: string, pid: number | undefined, signal?: AbortSignal) {
  if (!pid) return false;
  const timeout = AbortSignal.timeout(1_000);
  const response = await fetch(`${url}/api/health`, {
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  const body = response.ok ? await response.json() as { app?: string; pid?: number } : null;
  return body?.app === "ai-bot" && body.pid === pid;
}
