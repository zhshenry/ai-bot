import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test, vi } from "vitest";
import { CompanyCliInstaller } from "../../shared/welink-cli-install.mjs";
import type { RouteContext } from "../routes/table.ts";
import * as cli from "./cli.ts";
import { discoverSites } from "./discovery.ts";
import { codeHubRoutes } from "./routes.ts";

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

test.runIf(process.platform === "win32")("CodeHub only migrates grants and projects to the same verified account", async () => {
  const dir = mkdtempSync(join(tmpdir(), "codehub-upgrade-"));
  try {
    vi.stubEnv("AI_BOT_TEST_CODEHUB_ORIGIN", "");
    const file = join(dir, "codehub.json"), managed = join(dir, "tools", "codehub", "codehub-cli.exe");
    const saved = { site: "codehub-g.huawei.com", executable: join(dir, "codehub-cli.exe"), version: "1.0.0",
      account: "owner", user: 1, projects: [{ name: "team/demo", id: 10 }], revision: "first",
      grants: [{ bot: "bot", model: "model", origin: "https://example.test", key: "grant" }] };
    writeFileSync(file, JSON.stringify(saved));
    writeFileSync(saved.executable, "external");
    const read = vi.fn().mockResolvedValueOnce({ username: "owner", id: 2 }).mockResolvedValue({ username: "owner", id: 1 });
    vi.spyOn(cli, "codeHubCli").mockReturnValue({ read, login: vi.fn(), version: async () => "1.1.0" });
    const install = vi.spyOn(CompanyCliInstaller.prototype, "install").mockImplementation(async options => {
      try {
        await options!.activate!(managed, "1.1.0");
        return { phase: "done" };
      } catch { return { phase: "error" }; }
    });
    const route = codeHubRoutes({ dir, personal: true, bots: () => [], selection: () => undefined });
    const post = (companion = false, handle = route) => handle({
      path: "/api/codehub", method: "POST", auth: { kind: "loopback", trust: "owner" },
      req: { headers: companion ? { "x-ai-bot-companion": "1" } : {} },
      res: { once: vi.fn(), setHeader: vi.fn() }, json: vi.fn(),
      readBody: async () => ({ action: "upgrade", revision: "first", expected: "1.1.0" })
    } as unknown as RouteContext);
    await post(true);
    expect(install).not.toHaveBeenCalled();
    await post();
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual(saved);
    await post();
    expect(JSON.parse(readFileSync(file, "utf8"))).toMatchObject({
      revision: expect.not.stringMatching(/^first$/), executable: managed, version: "1.1.0",
      sites: [{ site: saved.site, binding: { account: saved.account, user: saved.user, projects: saved.projects, grants: saved.grants } }]
    });
    expect(read.mock.calls).toEqual([["user"], ["user"]]);
    expect(readFileSync(saved.executable, "utf8")).toBe("external");
    const migrated = JSON.parse(readFileSync(file, "utf8"));
    const multiple = { ...migrated, revision: "first", executable: saved.executable, version: saved.version,
      sites: [...migrated.sites, { site: "open.codehub.huawei.com", binding: { user: 4, account: "second", projects: [], grants: [] } }] };
    writeFileSync(file, JSON.stringify(multiple));
    const restart = codeHubRoutes({ dir, personal: true, bots: () => [], selection: () => undefined });
    await post(false, restart);
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual(multiple);
    read.mockResolvedValueOnce({ username: "owner", id: 1 }).mockResolvedValueOnce({ username: "second", id: 4 });
    await post(false, restart);
    expect(JSON.parse(readFileSync(file, "utf8"))).toMatchObject({ executable: managed, version: "1.1.0", sites: multiple.sites });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("local discovery returns only unique company hosts from CLI and approved Git remotes", async () => {
  const home = mkdtempSync(join(tmpdir(), "codehub-discovery-"));
  try {
    const cli = join(home, ".config", "codehub-cli"), project = join(home, "repo");
    mkdirSync(cli, { recursive: true });
    mkdirSync(join(project, ".git"), { recursive: true });
    writeFileSync(join(cli, "config.yml"), "hosts:\n  https://codehub-g.huawei.com:\n    token: SECRET\n  host: https://open.codehub.huawei.com\n  url: https://codehub.evil.com\n");
    writeFileSync(join(project, ".git", "config"), '[remote "origin"]\n url = git@codehub-eu.huawei.com:private/repo.git\n url = https://codehub-g.huawei.com/team/demo\n[other]\n url = https://codehub-test.huawei.com/other');
    const folders = { list: () => [{ path: project, id: "id", access: "read" as const, createdAt: 1 }], assert: vi.fn().mockResolvedValue(undefined) };
    const candidates = [{ site: "codehub-g.huawei.com", source: "cli" }, { site: "open.codehub.huawei.com", source: "cli" }];
    expect(await discoverSites(home, ["bot"], folders)).toEqual([...candidates, { site: "codehub-eu.huawei.com", source: "git" }]);
    expect(folders.assert).toHaveBeenCalledWith("bot", join(project, ".git", "config"), false);
    folders.assert.mockRejectedValue(new Error("revoked"));
    expect(await discoverSites(home, ["bot"], folders)).toEqual(candidates);
  } finally { rmSync(home, { recursive: true, force: true }); }
});

test.each([
  ["MFA required but no callback provided\n401\nhttp2: response body closed", "mfa_required"],
  ["credentials have expired, please run 'codehub-cli auth login'", "login_expired"],
  ["token expired", "login_expired"], ["not logged in", "login"],
  ["please run 'codehub-cli auth login'", "login"], ["401 unauthorized", "login"],
  ["failed to get token", "auth_failed"], ["failed to get credentials", "auth_failed"],
  ["403 forbidden", "denied"], ["404", "missing"],
  ["dial tcp: lookup host: no such host", "unavailable"],
  ["dial tcp host:443: connect: connection refused", "unavailable"],
  ["http2: response body closed", "request_failed"], ["", "request_failed"]
])("classifies CLI diagnostics without forwarding raw output: %s", (info, code) => {
  expect(cli.cliFailure("secret-stub " + info)).toBe(code);
});

test("missing CLI and malformed identities cannot establish a connection", async () => {
  const site = "codehub-g.huawei.com";
  const absent = cli.codeHubCli(join(tmpdir(), "missing-" + crypto.randomUUID(), "codehub-cli.exe"), site, AbortSignal.timeout(5000));
  await expect(absent.version()).rejects.toThrow("component");
  const { identity } = await import("./read.ts");
  await expect(identity(async () => ({ body: { username: "reader" } }))).rejects.toThrow();
  await expect(identity(async () => ({ body: { id: 7, username: "reader" } }))).resolves.toEqual({ id: 7, username: "reader" });
});
