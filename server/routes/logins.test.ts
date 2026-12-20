import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { BotLogins } from "../bot-logins.ts";
import { json, readBody } from "../harness/http.ts";
import { VaultStore } from "../vault-store.ts";

import { type RequestAuth } from "../request-auth.ts";
import { createLoginRoutes, LOGIN_ERRORS } from "./logins.ts";
import { dispatchRoutes } from "./table.ts";

const PASSWORD = "fake-Settings-pass-1";
const NEW_PASSWORD = "fake-Settings-pass-2";
const KEY = "JBSWY3DPEHPK3PXP";

const servers: Server[] = [];
const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise((done) => server.close(done))));
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

async function serve() {
  const dir = mkdtempSync(join(tmpdir(), "aibot-login-routes-"));
  dirs.push(dir);
  const store = new VaultStore({ dataDir: dir });
  const logins = new BotLogins(store, []);
  const routes = [createLoginRoutes(logins.routes((id) => ["pepper", "quill"].includes(id)))];
  const answers: string[] = [];
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const auth = { kind: "loopback", scopes: ["admin"] } as unknown as RequestAuth;
    if (!await dispatchRoutes(routes, { req, res, url, path: url.pathname, method: req.method ?? "GET", auth, json, readBody })) json(res, 404, { from: "inline routes" });
  });
  servers.push(server);
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = async (method: string, path: string, body?: unknown, type = "application/json") => {
    const response = await fetch(base + path, { method, headers: { "content-type": type }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const text = await response.text();
    answers.push(text);
    return { status: response.status, body: JSON.parse(text), cache: response.headers.get("cache-control") };
  };
  return { store, logins, call, answers };
}

describe("Settings → Logins routes", () => {
  it("does not replace a legacy multi-host password by adding one of its hosts", async () => {
    const { call, store } = await serve();
    const previous = store.create({ site: "example.com", hosts: ["a.example.com", "b.example.com"], username: "admin", password: PASSWORD, bots: ["pepper"], exactHost: false, source: "settings" });
    expect((await call("POST", "/api/logins", { site: "b.example.com", username: "admin", password: NEW_PASSWORD })).status).toBe(409);
    expect(store.get(previous.id)).toMatchObject({ password: PASSWORD, bots: ["pepper"], exactHost: false });
  });

  it.each([["alice", "bob"], ["alice", "alice"], ["", ""]])("isolates sibling hosts for %j and %j by default", async (a, b) => {
    const { call, store, answers } = await serve();
    const first = (await call("POST", "/api/logins", { site: "https://one.example.com/login", username: a, password: PASSWORD, name: "  研发  ", totp: KEY })).body.login;
    const second = (await call("POST", "/api/logins", { site: "two.example.com", username: b, password: NEW_PASSWORD, name: "研发" })).body.login;
    expect(first.id).not.toBe(second.id);
    expect((await call("GET", "/api/logins")).body.logins).toHaveLength(2);
    expect(store.usableFor("one.example.com", "pepper")).toMatchObject([{ id: first.id, name: "研发", password: PASSWORD }]);
    expect(store.usableFor("two.example.com", "pepper")).toMatchObject([{ id: second.id, password: NEW_PASSWORD }]);
    expect(store.usableFor("example.com", "pepper")).toEqual([]);
    const url = "/api/logins/" + first.id;
    expect((await call("PATCH", url, { name: "生产" })).body.login).toMatchObject({ name: "生产", hasTotp: true });
    expect(store.get(first.id)?.password).toBe(PASSWORD);
    expect((await call("PATCH", url, { name: " " })).body.login).not.toHaveProperty("name");
    expect(store.get(second.id)?.name).toBe("研发");
    expect((await call("PATCH", url, { name: 1 })).status).toBe(400);
    for (const answer of answers) for (const secret of [PASSWORD, NEW_PASSWORD, KEY]) expect(answer).not.toContain(secret);
  });

  it("retires both password managers without changing saved local logins or 1Password", async () => {
    const { call, store } = await serve();
    const saved = await call("POST", "/api/logins", { site: "example.com", username: "local", password: PASSWORD });
    expect(saved.status).toBe(201);
    for (const provider of ["bitwarden", "bitwarden-secrets"]) {
      for (const suffix of ["", "/refresh", "%3Alegacy-item"]) {
        for (const method of ["GET", "POST", "PATCH", "DELETE"]) {
          const result = await call(method, `/api/logins/${provider}${suffix}`, undefined, "text/plain");
          expect(result.status).toBe(410);
          expect(result.cache).toBe("no-store");
        }
      }
    }
    expect((await call("GET", "/api/logins")).body).toEqual({ logins: [saved.body.login] });
    expect(store.get(saved.body.login.id)?.password).toBe(PASSWORD);
  });

  it("add, list, change and delete a login, and never return its password or 2FA key", async () => {
    const { store, call, answers } = await serve();
    const added = await call("POST", "/api/logins", { site: "https://accounts.example.com/login", exactHost: false, username: " alice@example.com ", password: PASSWORD, totp: KEY, bots: ["pepper"] });
    expect(added.status).toBe(201);
    expect(added.body.login).toMatchObject({ site: "example.com", hosts: ["accounts.example.com"], exactHost: false, username: "alice@example.com", hasTotp: true, source: "settings", bots: ["pepper"] });
    const id = added.body.login.id;

    const listed = await call("GET", "/api/logins");
    expect(listed).toMatchObject({ status: 200, cache: "no-store" });
    expect(listed.body).toEqual({ logins: [added.body.login] });

    expect((await call("PATCH", `/api/logins/${id}`, { password: NEW_PASSWORD, bots: "all" })).body.login).toMatchObject({ bots: "all", hasTotp: true });
    expect(store.get(id)?.password).toBe(NEW_PASSWORD);
    expect((await call("PATCH", `/api/logins/${id}`, { totp: null })).body.login.hasTotp).toBe(false);
    expect((await call("PATCH", `/api/logins/${id}`, {})).status).toBe(200);
    expect(store.get(id)?.password).toBe(NEW_PASSWORD);

    for (const answer of answers) for (const secret of [PASSWORD, NEW_PASSWORD, KEY]) expect(answer).not.toContain(secret);

    expect((await call("PATCH", `/api/logins/${id}`, { exactHost: true })).body.login).toMatchObject({ exactHost: true, hosts: ["accounts.example.com"] });
    expect((await call("PATCH", `/api/logins/${id}`, { exactHost: "yes" })).body).toEqual({ error: LOGIN_ERRORS.exactHost });
    expect(store.get(id)?.exactHost).toBe(true);

    expect((await call("PATCH", `/api/logins/${id}`, { site: "https://d1abc.cloudfront.net/sign-in" })).body.login)
      .toMatchObject({ site: "d1abc.cloudfront.net", hosts: ["d1abc.cloudfront.net"], exactHost: true, username: "alice@example.com" });
    expect(store.get(id)?.password).toBe(NEW_PASSWORD);
    expect(store.usableFor("d1abc.cloudfront.net", "pepper").map((login) => login.id)).toEqual([id]);
    expect(store.usableFor("accounts.example.com", "pepper")).toEqual([]);
    expect((await call("PATCH", `/api/logins/${id}`, { site: "javascript:alert(1)" })).body).toEqual({ error: LOGIN_ERRORS.site });
    expect(store.get(id)?.site).toBe("d1abc.cloudfront.net");
    expect((await call("PATCH", `/api/logins/${id}`, { site: " " })).body).toEqual({ error: LOGIN_ERRORS.site });

    const other = (await call("POST", "/api/logins", { site: "portal.example.edu", username: "ALICE@example.com", password: PASSWORD })).body.login.id;
    expect(await call("PATCH", `/api/logins/${id}`, { site: "https://portal.example.edu/login" })).toMatchObject({ status: 409, body: { error: LOGIN_ERRORS.taken } });
    expect(store.get(id)?.site).toBe("d1abc.cloudfront.net");
    expect(await call("DELETE", `/api/logins/${other}`)).toMatchObject({ status: 200 });

    expect(await call("DELETE", `/api/logins/${id}`)).toMatchObject({ status: 200, body: { ok: true } });
    expect((await call("GET", "/api/logins")).body.logins).toEqual([]);
    expect((await call("DELETE", `/api/logins/${id}`)).status).toBe(404);
  });

  it.each([
    [{ site: "not a site", username: "a", password: PASSWORD }, LOGIN_ERRORS.site],
    [{ site: "example.com", name: "a".repeat(81), password: PASSWORD }, LOGIN_ERRORS.name],
    [{ site: "example.com", name: "one\ntwo", password: PASSWORD }, LOGIN_ERRORS.name],
    [{ site: "javascript:alert(1)", username: "a", password: PASSWORD }, LOGIN_ERRORS.site],
    [{ site: "example.com", username: "a" }, LOGIN_ERRORS.password],
    [{ site: "example.com", username: "a", password: "" }, LOGIN_ERRORS.password],
    [{ site: "example.com", username: "a", password: "x".repeat(513) }, LOGIN_ERRORS.long],
    [{ site: "example.com", username: "a", password: PASSWORD, totp: "not a key" }, LOGIN_ERRORS.totp],
    [{ site: "example.com", username: "a", password: PASSWORD, bots: ["nobody"] }, LOGIN_ERRORS.bots],
    [{ site: "example.com", username: "a", password: PASSWORD, exactHost: 1 }, LOGIN_ERRORS.exactHost],
  ])("refuses a login it cannot save: %j", async (body, error) => {
    const { call } = await serve();
    expect(await call("POST", "/api/logins", body)).toMatchObject({ status: 400, body: { error } });
    expect((await call("GET", "/api/logins")).body.logins).toEqual([]);
  });
});
