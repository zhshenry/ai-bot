import {

  chmodSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,

  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import {


  cuaUnavailableReason,
  decodeCuaConnection,

  gatedLocalComputer,
  readCuaConnection,

} from "./local-computer.ts";
import { SPAWNED_PROXIES } from "./proxy-paths.ts";

describe("local computer descriptor contract", () => {
  it("wraps only the transport while preserving descriptor identity and original driver environment", () => {
    const connection = {
      command: "/trusted/cua-driver", args: ["mcp", "--socket", "/trusted/driver.sock"],
      env: { CUA_DRIVER_EMBEDDED: "1", DISPLAY: ":4" },
      platform: "win32" as const, scope: "local-computer" as const, generation: "fixture-generation",
    };
    const gated = gatedLocalComputer(connection, { url: "http://127.0.0.1:1234/control", token: "fixture-token" });
    expect(gated).toMatchObject({ command: process.execPath, args: ["--experimental-strip-types", SPAWNED_PROXIES.localComputer], platform: "win32", scope: "local-computer", generation: connection.generation });
    expect(gated.env).toEqual({ ...connection.env, ELECTRON_RUN_AS_NODE: "1", AI_BOT_CUA_COMMAND: connection.command, AI_BOT_CUA_ARGS: JSON.stringify(connection.args), AI_BOT_CUA_PLATFORM: "win32", AI_BOT_CONTROL_URL: "http://127.0.0.1:1234/control", AI_BOT_CONTROL_TOKEN: "fixture-token", AI_BOT_COMPUTER_JOURNAL: "0" });
    expect(gated.args.join(" ")).not.toContain("fixture-token");
    expect(connection.env).not.toHaveProperty("AI_BOT_CONTROL_TOKEN");
  });
  it("records computer calls for saved steps only when the mount asks", () => {
    const connection = { command: "/trusted/cua-driver", args: ["mcp"], env: { AI_BOT_COMPUTER_JOURNAL: "1" }, platform: "win32" as const, scope: "local-computer" as const };
    const control = { url: "http://127.0.0.1:1234/control", token: "fixture-token" };
    expect(gatedLocalComputer({ ...connection, env: {} }, control, true).env.AI_BOT_COMPUTER_JOURNAL).toBe("1");
    expect(gatedLocalComputer({ ...connection, env: {} }, control).env.AI_BOT_COMPUTER_JOURNAL).toBe("0");
    expect(gatedLocalComputer(connection, control, false).env.AI_BOT_COMPUTER_JOURNAL).toBe("0");
  });
  it("owns the helper's Node mode even when the daemon environment disagrees", () => {
    const gated = gatedLocalComputer({ command: "/trusted/cua-driver", args: ["mcp"], env: { ELECTRON_RUN_AS_NODE: "0" }, platform: "win32", scope: "local-computer" }, { url: "http://127.0.0.1:1234/control", token: "fixture-token" });
    expect(gated.env.ELECTRON_RUN_AS_NODE).toBe("1");
  });
});

const temporaryDirectories: string[] = [];

function privateUserData(name: string) {
  const base = process.platform === "win32" ? tmpdir() : realpathSync("/tmp");
  const root = mkdtempSync(join(base, "aibot-local-computer-"));
  temporaryDirectories.push(root);
  const userData = join(root, name);
  mkdirSync(userData, { recursive: true, mode: 0o700 });
  chmodSync(userData, 0o700);
  return userData;
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe("local computer descriptor", () => {
  it("reports an unavailable reason without making that record mountable", () => {
    const reason = "embedded host failed: Screen Recording required; grant access in System Settings and restart AI Bot";
    const record = { mode: "unavailable", reason };
    expect(decodeCuaConnection(record, { platform: "win32" })).toBeNull();
    expect(cuaUnavailableReason(record, "win32")).toBe(reason);
    expect(cuaUnavailableReason(record, "linux")).toBeNull();
    expect(cuaUnavailableReason({ mode: "unavailable", reason: { message: reason } }, "win32")).toBeNull();
    expect(cuaUnavailableReason({ mode: "unavailable", reason, mcpCommand: "/fixture/driver" }, "win32")).toBeNull();
  });

  it("reads only the record it is pointed at, never a guessed home folder", () => {
    expect(readCuaConnection({ platform: "win32" })).toBeNull();
    expect(readCuaConnection({ platform: "win32", userData: "" })).toBeNull();
  });

  it("rejects an explicitly unavailable or malformed status on an otherwise complete connection", () => {
    const userData = privateUserData("contradictory-status");
    const file = join(userData, "cua-connection.json");
    const connection = {
      mode: "embedded", socketPath: "/fixture/cua.sock", mcpCommand: "/fixture/cua-driver",
      mcpArgs: ["mcp"], mcpEnv: {},
    };
    for (const status of ["unavailable", null, {}]) {
      writeFileSync(file, JSON.stringify({ ...connection, status }), { mode: 0o600 });
      expect(readCuaConnection({ platform: "win32", userData })).toBeNull();
      expect(readCuaConnection({ platform: "win32", userData })).toBeNull();
    }
  });

  it("still rejects an old embedded-looking Linux descriptor", () => {
    const userData = privateUserData("linux-forged-user-data");
    writeFileSync(
      join(userData, "cua-connection.json"),
      JSON.stringify({
        mode: "embedded",
        mcpCommand: "/tmp/cua-driver",
        mcpArgs: ["mcp", "--embedded"],
        mcpEnv: { CUA_DRIVER_EMBEDDED: "1" },
      }),
      { mode: 0o600 },
    );
    expect(readCuaConnection({ platform: "linux", userData })).toBeNull();
  });

  it("preserves the selected Windows descriptor contract", () => {
    const userData = privateUserData("windows-user-data");
    writeFileSync(
      join(userData, "cua-connection.json"),
      JSON.stringify({
        mode: "embedded",
        socketPath: "\\\\.\\pipe\\cua-driver",
        mcpCommand: "C:\\cua-driver.exe",
        mcpArgs: ["mcp"],
        mcpEnv: { CUA_DRIVER_EMBEDDED: "1" },
      }),
    );
    expect(readCuaConnection({ platform: "win32", userData })).toEqual({
      command: "C:\\cua-driver.exe",
      args: ["mcp"],
      env: { CUA_DRIVER_EMBEDDED: "1" },
      platform: "win32",
      scope: "local-computer",
    });
  });

  it("rejects malformed legacy argv and environment values", () => {
    const userData = privateUserData("invalid-user-data");
    writeFileSync(
      join(userData, "cua-connection.json"),
      JSON.stringify({ mode: "embedded", mcpCommand: "cua-driver", mcpArgs: "mcp" }),
    );
    expect(readCuaConnection({ platform: "win32", userData })).toBeNull();
    writeFileSync(join(userData, "cua-connection.json"), JSON.stringify({ mode: "unknown", mcpCommand: "cua-driver", mcpArgs: ["mcp"] }));
    expect(readCuaConnection({ platform: "win32", userData })).toBeNull();
  });
});
