import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import type { RouteContext } from "../routes/table.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { browserAccountChecks, browserAccountRoutes } from "./account-check.ts";
import type { BrowserEngineKind } from "./config.ts";

let dataDir: string;
let engine: BrowserEngineKind;
const reopen = () => browserAccountChecks(dataDir, () => engine);
beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), "browser-account-"));
  engine = "agent-browser";
});
afterEach(async () => { await removeTempDir(dataDir); });

it("gates only after a committed change and retains the old confirmation when a switch fails", () => {
  const checks = reopen();
  checks.stage("chrome", ["existing"]);
  expect(checks.pending("existing", "a")).toBeUndefined();
  engine = "chrome";
  const token = reopen().pending("existing", "a")!;
  expect(token).toBeTruthy();
  expect(checks.pending("new", "a")).toBeUndefined();
  expect(checks.pending("existing", null)).toBeUndefined();
  expect(checks.confirm("existing", "a", token)).toBe(true);
  checks.stage("agent-browser", ["existing"]);
  expect(reopen().pending("existing", "a")).toBeUndefined();
  engine = "agent-browser";
  expect(reopen().pending("existing", "a")).toBeTruthy();
  checks.stage("chrome", ["existing"]);
  engine = "chrome";
  expect(checks.confirm("existing", "a", token)).toBe(false);
});

it("binds a confirmation to one bot and partition, including after restart and temporary profile replacement", () => {
  const checks = reopen();
  checks.stage("chrome", ["a", "b"]);
  engine = "chrome";
  const token = checks.pending("a", "shared")!;
  expect(checks.confirm("b", "shared", token)).toBe(false);
  expect(checks.confirm("a", "different", token)).toBe(false);
  expect(checks.confirm("a", null, token)).toBe(false);
  expect(checks.confirm("a", "shared", token)).toBe(true);
  expect(reopen().pending("a", "shared")).toBeUndefined();
  expect(reopen().pending("b", "shared")).toBeTruthy();
  expect(reopen().pending("a", "fresh")).toBeTruthy();
});

it("refuses access when a stored verification is corrupt", () => {
  reopen().stage("chrome", ["a"]);
  engine = "chrome";
  writeFileSync(join(dataDir, "browser", "account-check-chrome.json"), "{");
  expect(() => reopen().pending("a", "bound")).toThrow("无法核对");
  expect(reopen().pending("a", null)).toBeUndefined();
});

it("only accepts a current, idle, local owner's explicit JSON confirmation", async () => {
  const checks = reopen();
  checks.stage("chrome", ["a"]);
  engine = "chrome";
  let ready = false;
  const route = browserAccountRoutes(checks, bot => bot === "a" ? { session: "bound", ready } : null);
  const call = async (method: string, token?: string, kind = "loopback", content = "application/json") => {
    const url = new URL("http://localhost/api/browser/account-check?bot=a");
    let result: { status: number; body: { required?: boolean; token?: string } } | undefined;
    await route({
      path: url.pathname, url, method, auth: { kind, scopes: ["admin"] },
      req: { headers: { "content-type": content, host: url.host } }, res: { setHeader() {} },
      readBody: async () => ({ bot: "a", token }),
      json: (_: unknown, status: number, body: object) => { result = { status, body }; },
    } as unknown as RouteContext);
    return result!;
  };
  const { body } = await call("GET");
  expect(body.required).toBe(true);
  expect((await call("POST", body.token)).status).toBe(409);
  ready = true;
  expect((await call("POST", body.token, "session")).status).toBe(403);
  expect((await call("POST", body.token, "loopback", "text/plain")).status).toBe(415);
  expect((await call("POST", "invalid")).status).toBe(409);
  expect((await call("GET")).body.required).toBe(true);
  expect(await call("POST", body.token)).toEqual({ status: 200, body: { required: false } });
  expect((await call("POST", body.token)).status).toBe(409);
  expect((await call("GET")).body.required).toBe(false);
});
