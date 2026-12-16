import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test, vi } from "vitest";
import { CompanyCliInstaller } from "../../shared/welink-cli-install.mjs";
import type { RouteContext } from "../routes/table.ts";
import * as cli from "./cli.ts";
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
    vi.spyOn(cli, "codeHubCli").mockReturnValue({ read, version: async () => "1.1.0" });
    const install = vi.spyOn(CompanyCliInstaller.prototype, "install").mockImplementation(async options => {
      try {
        await options!.activate!(managed, "1.1.0");
        return { phase: "done" };
      } catch { return { phase: "error" }; }
    });
    const route = codeHubRoutes({ dir, personal: true, bots: () => [], selection: () => undefined });
    const post = (companion = false) => route({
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
    expect(JSON.parse(readFileSync(file, "utf8"))).toMatchObject({ ...saved, revision: expect.not.stringMatching(/^first$/), executable: managed, version: "1.1.0" });
    expect(read.mock.calls).toEqual([["user"], ["user"]]);
    expect(readFileSync(saved.executable, "utf8")).toBe("external");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
