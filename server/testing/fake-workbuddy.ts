import { createServer } from "node:http";
import { randomUUID } from "node:crypto";

export async function startFakeWorkBuddy() {
  const state = { account: "wb-fixture", approved: false, checked: false, active: true, expired: false, period: "2026-12-08", mode: "normal" as "normal" | "unknown" | "blocked" | "lost", refreshes: 0, claims: 0 };
  const calls: Array<{ path: string; method: string; account?: string; authorized: boolean }> = [];
  const tokens = new Set<string>(); let origin = "";
  const server = createServer(async (req, res) => {
    for await (const _chunk of req) { /* Consume the request before answering. */ }
    const url = new URL(req.url!, origin), path = url.pathname;
    calls.push({ path, method: req.method!, ...(req.headers["x-user-id"] ? { account: String(req.headers["x-user-id"]) } : {}), authorized: !!req.headers.authorization });
    res.setHeader("Content-Type", "application/json"); res.setHeader("Date", new Date(`${state.period}T12:00:00+08:00`).toUTCString());
    const answer = (body: unknown, code = 200) => { res.statusCode = code; res.end(JSON.stringify(body)); };
    const issue = () => { const token = `fixture-access-${randomUUID()}`; tokens.add(token); return { accessToken: token, refreshToken: "fixture-private-refresh", expiresIn: 3600, domain: "www.workbuddy.cn" }; };
    if (path === "/v2/plugin/auth/state") return answer({ code: 0, data: { state: randomUUID(), authUrl: `${origin}/authorize` } });
    if (path === "/v2/plugin/auth/token") return answer(state.approved ? { code: 0, data: issue() } : { code: 11217 });
    if (path === "/v2/plugin/auth/token/refresh" && req.headers["x-refresh-token"] === "fixture-private-refresh") { state.refreshes++; state.expired = false; return answer({ code: 0, data: issue() }); }
    if (!tokens.has(String(req.headers.authorization).replace(/^Bearer /, "")) || state.expired) return answer({ code: 401 }, 401);
    if (path === "/v2/plugin/account") return answer({ code: 0, data: { uid: state.account, nickname: "Fixture WorkBuddy", type: "personal" } });
    if (req.headers["x-user-id"] !== state.account) return answer({ code: 403 }, 403);
    if (path === "/v2/billing/meter/checkin-activity-status") return answer({ code: 0, data: { active: state.active, today_checked_in: state.checked, daily_credit: 100 } });
    if (path === "/v2/billing/meter/daily-checkin") {
      state.claims++;
      if (state.mode === "blocked") return answer({ code: 9095 }, 403);
      if (state.mode === "lost") return req.socket.destroy();
      state.checked = true;
      if (state.mode === "unknown") return req.socket.destroy();
      return answer({ code: 0, credit: 100, streak_days: 1 });
    }
    answer({ code: 404 }, 404);
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  return { origin, state, calls, close: async () => { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); } };
}
