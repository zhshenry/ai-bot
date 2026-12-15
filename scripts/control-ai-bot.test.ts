// What crosses from the launching shell into a fixture server: only what a
// test scripted on purpose. A real OpenAI key must never reach a fixture that
// could send it to OpenAI.
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { describe, expect, it } from "vitest";

import { verificationServerArgs, verificationServerEnvironment } from "./control-ai-bot.ts";
import { waitForExit } from "../server/testing/cleanup.ts";

const childEnv = (parentEnv: NodeJS.ProcessEnv) => verificationServerEnvironment(parentEnv, join(tmpdir(), "aibot-fixture-env"), 9100);

it("enables desktop check-in fixtures only with an explicitly owned loopback provider", () => {
  expect(childEnv({ AI_BOT_TEST_DESKTOP_CHECKIN: "1", AI_BOT_TEST_QODER_CHECKIN_ORIGIN: "http://127.0.0.1:9101" })).toMatchObject({ AI_BOT_TEST_DESKTOP_CHECKIN: "1", AI_BOT_TEST_QODER_CHECKIN_ORIGIN: "http://127.0.0.1:9101" });
  const denied = childEnv({ AI_BOT_TEST_DESKTOP_CHECKIN: "1", AI_BOT_TEST_TRAE_CHECKIN_ORIGIN: "https://api.trae.cn" });
  expect(denied).not.toHaveProperty("AI_BOT_TEST_DESKTOP_CHECKIN"); expect(denied).not.toHaveProperty("AI_BOT_TEST_TRAE_CHECKIN_ORIGIN");
});

it.skipIf(process.platform !== "win32")("gives Windows PowerShell only trusted OS modules without inheriting user modules or credentials", () => {
  const env = childEnv({ SystemRoot: "C:\\Windows", PSModulePath: "C:\\private\\modules", PATH: "C:\\private\\bin", OPENAI_API_KEY: "secret" });
  expect(env.PSModulePath).toBe(join("C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "Modules", "CimCmdlets"));
  expect(env.PATH).not.toContain("private");
  expect(env).not.toHaveProperty("OPENAI_API_KEY");
  expect(env.HOME).toBe(join(tmpdir(), "aibot-fixture-env"));
  expect(env.USERPROFILE).toBe(env.HOME);
});

it("delivers a graceful stop to an owned fixture process through IPC on Windows too", async () => {
  const args = verificationServerArgs({}).slice(0, -1);
  const child = spawn(process.execPath, [...args, "-e", "process.on('SIGTERM', () => { process.stdout.write('stopped'); process.exit(0); }); process.send('ready');"], { stdio: ["ignore", "pipe", "pipe", "ipc"], windowsHide: true });
  let output = "";
  child.stdout!.on("data", chunk => { output += chunk; });
  try {
    expect((await once(child, "message"))[0]).toBe("ready");
    child.send("aibot-fixture-stop");
    await waitForExit(child);
    expect(child.exitCode).toBe(0);
    expect(output).toBe("stopped");
  } finally { await waitForExit(child, { signal: "SIGTERM" }); }
});

describe("a fixture driven from a real browser", () => {
  it("trusts this machine's browsers as `pnpm dev` does, unless the caller tests the sign-in", () => {
    expect(childEnv({}).AI_BOT_DEV_TRUST_LOCAL_BROWSER).toBe("1");
    expect(childEnv({ AI_BOT_DEV_TRUST_LOCAL_BROWSER: "0" })).not.toHaveProperty("AI_BOT_DEV_TRUST_LOCAL_BROWSER");
  });

  it("boots on the bundled model list, never the one published on main", () => {
    expect(childEnv({}).AI_BOT_DISABLE_MODEL_MANIFEST_FETCH).toBe("1");
    expect(childEnv({ AI_BOT_DISABLE_MODEL_MANIFEST_FETCH: "0" }).AI_BOT_DISABLE_MODEL_MANIFEST_FETCH).toBe("1");
  });

  it("checks every narrowed save of bots.json against the whole serialization", () => {
    expect(childEnv({}).AI_BOT_BOTS_SAVE_CHECK).toBe("1");
  });
});

describe("the fixture's fake engine knobs", () => {
  it("keeps Pi traces inside its own temporary home even when the parent names another path", () => {
    const env = childEnv({ AI_BOT_TEST_PI_TRACE: "/private/turn.json", AI_BOT_TEST_PI_PROMPTS: "/private/prompts.jsonl" });
    expect(env.AI_BOT_TEST_PI_TRACE).toBe(join(tmpdir(), "aibot-fixture-env", "pi-turn.json"));
    expect(env.AI_BOT_TEST_PI_PROMPTS).toBe(join(tmpdir(), "aibot-fixture-env", "pi-prompts.jsonl"));
  });

  it("lets the Claude fake's knobs and the Codex fake's background-call knobs cross, and nothing else", () => {
    const env = childEnv({
      FAKE_CLAUDE_TEXT_ROUTES: "/tmp/routes.json", FAKE_CODEX_TEXT_ROUTES: "/tmp/codex-routes.json", FAKE_CODEX_TEXT_LOG: "/tmp/codex.jsonl",
      FAKE_CODEX_MODE: "approval", FAKE_CODEX_DUMP: "/tmp/codex-dump.json", SOME_SECRET: "x",
    });
    expect(env).toMatchObject({ FAKE_CLAUDE_TEXT_ROUTES: "/tmp/routes.json", FAKE_CODEX_TEXT_ROUTES: "/tmp/codex-routes.json", FAKE_CODEX_TEXT_LOG: "/tmp/codex.jsonl" });
    for (const key of ["FAKE_CODEX_MODE", "FAKE_CODEX_DUMP", "SOME_SECRET"]) expect(env, key).not.toHaveProperty(key);
  });

  it("lets every fake's scripted stream cross, for a reply that arrives in pieces", () => {
    const env = childEnv({ FAKE_STREAM_SCRIPT: "/tmp/script.json", FAKE_STREAM_CADENCE: "3:90", FAKE_ACP_DUMP: "/tmp/acp.json" });
    expect(env).toMatchObject({ FAKE_STREAM_SCRIPT: "/tmp/script.json", FAKE_STREAM_CADENCE: "3:90" });
    expect(env).not.toHaveProperty("FAKE_ACP_DUMP");
  });
});

describe("retired Netlify fixture settings", () => {
  it("does not pass a provider address into the fixture", () => {
    for (const url of ["http://127.0.0.1:4010/api/v1", "https://api.netlify.com/api/v1", ""]) {
      expect(childEnv({ AI_BOT_NETLIFY_API_URL: url }), url).not.toHaveProperty("AI_BOT_NETLIFY_API_URL");
    }
  });
});

describe("the fixture's Live call environment", () => {
  it("passes a loopback fake GPT-Live and its key through", () => {
    expect(childEnv({ AI_BOT_OPENAI_LIVE_URL: " http://127.0.0.1:4100 ", AI_BOT_OPENAI_LIVE_KEY: "sk-fake" }))
      .toMatchObject({ AI_BOT_OPENAI_LIVE_URL: "http://127.0.0.1:4100", AI_BOT_OPENAI_LIVE_KEY: "sk-fake" });
    const noKey = childEnv({ AI_BOT_OPENAI_LIVE_URL: "http://127.0.0.1:4100" });
    expect(noKey.AI_BOT_OPENAI_LIVE_URL).toBe("http://127.0.0.1:4100");
    expect(noKey).not.toHaveProperty("AI_BOT_OPENAI_LIVE_KEY");
  });

  it("drops any other Live URL, and never lets the key cross without the fake", () => {
    for (const url of ["https://api.openai.com", "http://localhost:4100", "http://127.0.0.1:4100/v1", "http://192.0.2.1:4100", "http://127.0.0.1", ""]) {
      const env = childEnv({ AI_BOT_OPENAI_LIVE_URL: url, AI_BOT_OPENAI_LIVE_KEY: "sk-real" });
      expect(env, url).not.toHaveProperty("AI_BOT_OPENAI_LIVE_URL");
      expect(env, url).not.toHaveProperty("AI_BOT_OPENAI_LIVE_KEY");
    }
    expect(childEnv({ AI_BOT_OPENAI_LIVE_KEY: "sk-real" })).not.toHaveProperty("AI_BOT_OPENAI_LIVE_KEY");
  });
});

describe("retired Cloud hosting fixture settings", () => {
  it("does not pass a relay address or its token into the fixture", () => {
    for (const url of ["http://127.0.0.1:4400/api/cloud/services/hosting/v1", "https://cloud.example.test/api/cloud/services/hosting/v1", ""]) {
      const env = childEnv({ AI_BOT_CLOUD_HOSTING_URL: url, AI_BOT_CLOUD_HOSTING_TOKEN: "aibot_host_real" });
      expect(env, url).not.toHaveProperty("AI_BOT_CLOUD_HOSTING_URL");
      expect(env, url).not.toHaveProperty("AI_BOT_CLOUD_HOSTING_TOKEN");
    }
  });
});

describe("the fixture's X research relay", () => {
  it("passes a loopback relay stub and its token through, the token only with the stub", () => {
    expect(childEnv({ AI_BOT_CLOUD_X_URL: " http://127.0.0.1:4200/api/cloud/services/x ", AI_BOT_CLOUD_X_TOKEN: "aibot_x_fixture" }))
      .toMatchObject({ AI_BOT_CLOUD_X_URL: "http://127.0.0.1:4200/api/cloud/services/x", AI_BOT_CLOUD_X_TOKEN: "aibot_x_fixture" });
    for (const url of ["https://cloud.example.test/api/cloud/services/x", "http://localhost:4200/api/cloud/services/x", "http://192.0.2.1:4200", "http://127.0.0.1:4200/../x?y", ""]) {
      const env = childEnv({ AI_BOT_CLOUD_X_URL: url, AI_BOT_CLOUD_X_TOKEN: "aibot_x_real" });
      expect(env, url).not.toHaveProperty("AI_BOT_CLOUD_X_URL");
      expect(env, url).not.toHaveProperty("AI_BOT_CLOUD_X_TOKEN");
    }
    expect(childEnv({ AI_BOT_TREG_URL: " http://127.0.0.1:4300 " })).toMatchObject({ AI_BOT_TREG_URL: "http://127.0.0.1:4300" });
    for (const url of ["https://treg.to", "http://localhost:4300", "http://127.0.0.1:4300/x", ""]) expect(childEnv({ AI_BOT_TREG_URL: url }), url).not.toHaveProperty("AI_BOT_TREG_URL");
  });
});

