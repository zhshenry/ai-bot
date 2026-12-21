import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { downloadTmeet, tmeetArchive } from "./tmeet-download.ts";
import { prepareTmeet, TencentMeeting, tmeetDependency } from "./tmeet-connection.ts";

const signal = new AbortController().signal;
let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "tmeet-transfer-"));
  vi.stubEnv("AI_BOT_TEST_OFFICE_ORIGIN", undefined);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
  rmSync(dir, { recursive: true, force: true });
});

test("a configured connector source blocks the legacy connect path from downloading a missing CLI", async () => {
  vi.stubEnv("AI_BOT_PUBLIC_CONNECTOR_SOURCE", "{}");
  const download = vi.fn();
  vi.stubGlobal("fetch", download);
  const add = vi.fn();
  const office = new TencentMeeting({ supported: true, dataDir: dir, servers: () => ({}), config: { add, remove: vi.fn() } });
  expect(await tmeetDependency(dir)).toMatchObject({ installed: false, bytes: 18_994_739, version: "1.1.5" });
  office.connect();
  await vi.waitFor(() => expect(office.status().problem).toBe("unavailable"));
  expect(office.status().connected).toBe(false);
  expect(download).not.toHaveBeenCalled();
  expect(add).not.toHaveBeenCalled();
});

async function interrupt(tag = '"valid"') {
  const controller = new AbortController();
  await expect(downloadTmeet(dir, controller.signal, async () => new Response("abc", { headers: { etag: tag } }),
    () => controller.abort())).rejects.toMatchObject({ name: "AbortError" });
}

test("cancellation preserves only a strongly identified prefix, then uses Range and If-Range", async () => {
  await interrupt();
  const progress = vi.fn();
  const request = vi.fn(async () => new Response("defg", { status: 206, headers: {
    etag: '"valid"', "Content-Range": "bytes 3-18994738/18994739",
  } }));
  await expect(downloadTmeet(dir, signal, request, progress)).rejects.toThrow("Unexpected component");
  expect(request).toHaveBeenCalledWith(tmeetArchive.source, expect.objectContaining({
    credentials: "omit", redirect: "error", headers: expect.objectContaining({ Range: "bytes=3-", "If-Range": '"valid"' }),
  }));
  expect(progress.mock.calls.flat()).toEqual([3, 7]);
});

test.each(["ignored", "changed", "bad-range", "unsatisfied", "weak"])("does not splice bytes when the range is %s", async failure => {
  await interrupt(failure === "weak" ? 'W/"weak"' : '"valid"');
  const progress = vi.fn();
  const request = vi.fn(async (_url: unknown, _init?: RequestInit) => new Response("12345"));
  if (failure === "changed" || failure === "bad-range" || failure === "unsatisfied") {
    request.mockResolvedValueOnce(new Response("stale", { status: failure === "unsatisfied" ? 416 : 206,
      headers: { etag: failure === "changed" ? '"different"' : '"valid"',
        "Content-Range": failure === "bad-range" ? "bytes 0-18994738/18994739" : "bytes 3-18994738/18994739" } }));
  }
  await expect(downloadTmeet(dir, signal, request, progress)).rejects.toThrow("Unexpected component");
  expect(progress.mock.calls.flat()).toEqual([5]);
  expect(existsSync(join(dir, "tmeet.tgz.part"))).toBe(false);
  if (failure !== "ignored") expect(request.mock.calls.at(-1)?.[1]?.headers).not.toHaveProperty("Range");
});

test("CLI version, digest and size are pinned even on a resumed transfer", async () => {
  writeFileSync(join(dir, "tmeet.tgz.part"), '1.1.5\twrong\t"old"\nabc');
  const request = vi.fn(async (_url: unknown, _init?: RequestInit) => new Response(new Uint8Array(tmeetArchive.bytes),
    { headers: { etag: '"current"' } }));
  await expect(prepareTmeet(dir, signal, request)).rejects.toThrow("Unexpected component");
  expect(request.mock.calls[0]?.[1]?.headers).not.toHaveProperty("Range");
  expect(existsSync(join(dir, "tmeet.tgz.part"))).toBe(false);
  expect(existsSync(join(dir, "tmeet.exe"))).toBe(false);
  await expect(prepareTmeet(dir, signal, async () => new Response("bad",
    { headers: { "Content-Length": "18994740" } }))).rejects.toThrow("download failed");
});

test("data over 230 seconds stays live, but 30 seconds with no progress cancels", async () => {
  vi.useFakeTimers();
  const progress = vi.fn(() => vi.advanceTimersByTime(23_000));
  const slow = async () => new Response(new ReadableStream({
    start(controller) {
      for (let i = 0; i < 10; i++) controller.enqueue(new Uint8Array([i]));
      controller.close();
    },
  }));
  await expect(downloadTmeet(dir, signal, slow, progress)).rejects.toThrow("Unexpected component");
  expect(progress).toHaveBeenCalledTimes(10);
  await expect(downloadTmeet(dir, signal, async (_url, init) => {
    vi.advanceTimersByTime(30_001);
    init!.signal!.throwIfAborted();
    return new Response("stalled");
  })).rejects.toThrow("stalled");
});
