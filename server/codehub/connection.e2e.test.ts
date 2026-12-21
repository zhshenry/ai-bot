import { createServer } from "node:http";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { launchVerificationServer } from "../../scripts/control-ai-bot.ts";
import { localFixtureClient } from "../testing/local-api.ts";

test("CodeHub uses the granted Pi model only, without saving source in chat or executing writes", async () => {
  const head = "a".repeat(40), base = "b".repeat(40), host = "https://codehub-g.huawei.com";
  const calls: string[][] = [], prompts: string[] = [];
  let user = 24, offline = false, mfa = false, loginOk = false;
  const other = "codehub-east.huawei.com", second = "https://" + other;
  const info = { iid: 42, title: "Review", state: "opened", changes_count: "1", diff_refs: { head_sha: head, base_sha: base } };
  const server = createServer(async (req, res) => {
    let raw = "";
    for await (const part of req) raw += part;
    const args = JSON.parse(raw);
    calls.push(args);
    if (args[0] === "--version") return res.end("CodeHub CLI v1.2.3");
    if (args[0] === "auth") { res.statusCode = loginOk ? 200 : 400; return res.end("SENSITIVE"); }
    if (args[4] === second && mfa) {
      res.statusCode = 400;
      return res.end("SENSITIVE\nMFA required but no callback provided\nfailed to get credentials\nplease run 'codehub-cli auth login'\nhttp2: response body closed");
    }
    if (args[4] === second && offline) { res.statusCode = 503; return res.end(); }
    const path = args[2].replace("/api/v4/", "");
    const values: Record<string, unknown> = {
      user: args[4] === second ? { body: { id: 99, username: "second" } } : { id: user, username: "reader" },
      "projects/team%2Fdemo": { id: 7, path_with_namespace: "team/demo", web_url: args[4] + "/team/demo" },
      "projects/7/merge_requests/42": info,
      "projects/7/merge_requests/42/notes?per_page=30&page=1": [{ body: "Existing discussion" }],
      "projects/7/merge_requests/42/changes": { ...info, changes: [{ old_path: "app.ts", new_path: "app.ts", diff: "+PRIVATE_DIFF" }] },
      ["projects/7/repository/files/app.ts?ref=" + head]: { file_path: "app.ts", content: Buffer.from("PRIVATE_SOURCE").toString("base64"), encoding: "base64" },
    };
    if (!values[path]) res.statusCode = 404;
    res.end(JSON.stringify(values[path]));
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  const port = (server.address() as { port: number }).port;
  const fixture = await launchVerificationServer({ AI_BOT_TEST_CODEHUB_ORIGIN: "http://127.0.0.1:" + port }, undefined, undefined, undefined, undefined, {
    scripted: true, generateText: prompt => { prompts.push(prompt); return "Review fixture"; },
  });
  try {
    const { request } = localFixtureClient(fixture.info.url);
    const { bot } = await request("POST", "/api/bots", { name: "Review bot" }, 201);
    const path = "/api/codehub", url = host + "/team/demo/merge_requests/42";
    const post = (action: string, extra = {}, status = 200) => request("POST", path, { action, revision: state.revision, ...extra }, status);
    let state = await request("GET", path);
    expect(state.connected).toBe(false);
    expect(calls).toEqual([]);
    state = await post("connect");
    expect(state.connected).toBe(true);
    const query = { text: url, bot: bot.id, thread: bot.threadId };
    state = await post("add", { text: url });
    const before = calls.length;
    expect(await post("read", query, 400)).toEqual({ error: "grant" });
    state = await post("grant", { bot: bot.id, key: state.choices.find((c: { bot: string }) => c.bot === bot.id)?.key });
    expect(state.sites[0].grants).toHaveLength(1);
    expect(await post("read", { ...query, text: url.replace("team", "other") }, 400)).toEqual({ error: "denied" });
    expect(await post("read", { ...query, text: url.replace("codehub-g", "open.codehub") }, 400)).toEqual({ error: "link" });
    expect(calls.length).toBe(before);
    expect(await post("read", query)).toMatchObject({ text: "Review fixture", files: 1, notes: 1, partial: false, changed: false });
    expect(prompts.filter(p => p.includes("PRIVATE_DIFF") && p.includes("Existing discussion") && p.includes("PRIVATE_SOURCE"))).toHaveLength(1);
    expect(calls.slice(1).every(a => a[0] === "api" && a[1] === "GET" && a[3] === "-H" && a[4] === host)).toBe(true);
    expect(readFileSync(join(fixture.info.dataDir, "codehub.json"), "utf8")).not.toContain("PRIVATE_");
    const revision = state.revision;
    state = await post("grant", { bot: bot.id });
    expect(await post("read", query, 400)).toEqual({ error: "grant" });
    expect(await post("read", { ...query, revision }, 400)).toEqual({ error: "stale" });
    state = await post("grant", { bot: bot.id, key: state.choices.find((c: { bot: string }) => c.bot === bot.id).key });
    info.diff_refs.head_sha = "c".repeat(40);
    const recheck = await post("read", { ...query, previous: { version: head, text: "Check this finding" } });
    expect(recheck.version).toContain("cccccccccc");
    expect(prompts.at(-1)).toContain("Check this finding");
    await request("PATCH", "/api/bots/" + bot.id, { toolScope: { deny: ["mcp:codehub:CODEHUB_READ"] } });
    expect(await post("read", query, 400)).toEqual({ error: "grant" });
    await request("PATCH", "/api/bots/" + bot.id, { toolScope: { deny: [] } });
    const count = calls.length;
    for (const site of ["codehub.evil.org", "codehub-g.huawei.com.attacker.net", "evilcodehub.huawei.com", other + ":123"]) {
      expect(await post("save", { site }, 400)).toEqual({ error: "format" });
    }
    state = await post("save", { site: other });
    expect(await post("save", { site: other }, 400)).toEqual({ error: "stale" });
    expect(state.sites[1]).toEqual({ site: other, connected: false, projects: [], grants: [] });
    const secondQuery = { ...query, text: url.replace(host, second) };
    expect(await post("read", secondQuery, 400)).toEqual({ error: "check" });
    expect(await post("read", { ...query, text: "CodeHub MR" }, 400)).toEqual({ error: "link" });
    expect(await post("read", { ...query, site: other }, 400)).toEqual({ error: "link" });
    expect(calls).toHaveLength(count);
    state = await post("connect", { site: other });
    state = await post("add", { site: other, text: "team/demo" });
    expect(await post("read", secondQuery, 400)).toEqual({ error: "grant" });
    state = await post("grant", { site: other, bot: bot.id, key: state.sites[0].grants[0].key });
    const start = calls.length;
    expect(await post("read", secondQuery)).toMatchObject({ source: secondQuery.text, text: "Review fixture" });
    expect(calls.slice(start).every(a => a[4] === second)).toBe(true);
    offline = true;
    state = await post("checkAll");
    expect(state.sites).toMatchObject([{ connected: true }, { account: "second", connected: false, problem: "unavailable", projects: ["team/demo"] }]);
    expect(await post("read", secondQuery, 400)).toEqual({ error: "unavailable" });
    expect(await post("read", query)).toMatchObject({ source: url });
    offline = false;
    state = await post("checkAll");
    expect(state.sites[1].connected).toBe(true);
    expect(state.sites[1].grants).toHaveLength(1);
    const retry = { site: other, username: "second" };
    const logins = () => calls.filter(a => a[0] === "auth");
    expect(await post("login", { ...retry, username: "a --all" }, 400)).toEqual({ error: "format" });
    expect(await post("login", { ...retry, password: "forbidden" }, 400)).toEqual({ error: "format" });
    expect(logins()).toEqual([]);
    mfa = true;
    expect(await post("read", secondQuery, 400)).toEqual({ error: "mfa_required" });
    state = await request("GET", path);
    expect(state.sites).toMatchObject([{ connected: true }, { connected: false, problem: "mfa_required" }]);
    expect(JSON.stringify(state)).not.toContain("SENSITIVE");
    expect(await post("read", query)).toMatchObject({ source: url });
    state = await post("checkAll");
    expect(state.sites[1].problem).toBe("mfa_required");
    expect(await post("login", retry, 400)).toEqual({ error: "login_failed" });
    expect(calls.at(-1)).toEqual(["auth", "login", "--username", "second", "-H", second]);
    loginOk = true;
    expect(await post("login", retry, 400)).toEqual({ error: "mfa_required" });
    mfa = false;
    expect(await post("login", { ...retry, username: "someone" }, 400)).toEqual({ error: "account" });
    expect((await request("GET", path)).sites[1].connected).toBe(false);
    state = await post("login", retry);
    expect(calls.at(-1)).toEqual(["api", "GET", "/api/v4/user", "-H", second, "--no-cache"]);
    expect(state.sites).toMatchObject([{ connected: true }, { connected: true, account: "second", projects: ["team/demo"] }]);
    expect(state.sites[1].grants).toHaveLength(1);
    expect(logins().every(a => a[5] === second && !a.includes("--all"))).toBe(true);
    expect(readFileSync(join(fixture.info.dataDir, "codehub.json"), "utf8")).not.toContain("SENSITIVE");
    user++;
    expect(await post("read", query, 400)).toEqual({ error: "account" });
    expect((await request("GET", path)).sites).toMatchObject([{ connected: false, problem: "account" }, { connected: true }]);
    state = await post("disconnect", { site: other });
    expect(state.connected).toBe(false);
    state = await post("disconnect");
    expect(state).toMatchObject({ configured: false, sites: [] });
    state = await post("save", { site: other });
    state = await post("login", retry);
    expect(state.sites).toEqual([expect.objectContaining({ site: other, connected: true, account: "second", projects: [], grants: [] })]);
  } finally { await fixture.close(); server.close(); }
}, 120000);
