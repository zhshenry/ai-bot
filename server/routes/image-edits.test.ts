import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { IncomingMessage, ServerResponse } from "node:http";
import { Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { GeneratedImage } from "../image-generation.ts";
import { createImageToolRoutes, IMAGE_MESSAGES } from "./image-tools.ts";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");
const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

function fixture(personTurn = true) {
  const dir = mkdtempSync(join(tmpdir(), "omb-edit-route-")); dirs.push(dir);
  const root = join(dir, "working"); mkdirSync(root);
  writeFileSync(join(root, "reference.png"), PNG); writeFileSync(join(dir, "outside.png"), PNG);
  const attached: GeneratedImage[] = [];
  const fetchImpl = vi.fn<typeof fetch>(async (url) => String(url).includes("multimodal-generation")
    ? Response.json({ output: { choices: [{ message: { content: [{ image: "https://dashscope-result-sh.oss-cn-shanghai.aliyuncs.com/edited.png" }] } }] } })
    : String(url).endsWith("edited.png") ? new Response(PNG) : Response.json({ data: [{ b64_json: PNG.toString("base64") }] }));
  const routes = createImageToolRoutes({
    config: () => ({ imageGen: { primary: { provider: "seedream" }, fallback: { provider: "bailian" }, seedreamKey: "seedream-key", bailianKey: "bailian-key", maxPerTurn: 1 } }),
    dataDir: dir, fetchImpl, liveTurn: () => "turn", key: (thread, turn) => `${thread}:${turn}`,
    images: () => attached.length, park: (_key, image) => { attached.push(image); },
  });
  const res = new ServerResponse(new IncomingMessage(new Socket()));
  const call = async (body: Record<string, unknown>) => {
    let result: { status: number; body: Record<string, unknown> } | undefined;
    await routes.internal({ method: "POST", path: "/api/internal/images/edit", res,
      json: (_res, status, answer) => { result = { status, body: answer as Record<string, unknown> }; },
      readBody: async () => ({ prompt: "make the sky blue", image: "reference.png", ...body }),
      folders: async () => ({ roots: [root], vmWorkspace: null }), threadId: "thread", requireActive: () => {}, personTurn,
    });
    return result!;
  };
  return { call, fetchImpl, attached, res, outside: join(dir, "outside.png") };
}

describe("edit_image route", () => {
  it("forwards the selected provider and aspect, attaches the edit and shares the reply limit", async () => {
    const f = fixture();
    expect((await f.call({ provider: "bailian", aspect: "9:16" })).status).toBe(201);
    const body = JSON.parse(String(f.fetchImpl.mock.calls[0]![1]?.body));
    expect(body.input.messages[0].content[0].image).toBe(`data:image/png;base64,${PNG.toString("base64")}`);
    expect(body.parameters.size).toBe("1536*2688"); expect(f.attached).toEqual([{ bytes: PNG, mime: "image/png" }]);
    expect((await f.call({})).status).toBe(429);
    expect(f.fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("refuses a source outside the bot's folders before contacting a provider", async () => {
    const f = fixture(); const result = await f.call({ image: f.outside });
    expect(result.status).toBe(400); expect(result.body.error).toMatch(/Only files in your working folder/);
    expect(f.fetchImpl).not.toHaveBeenCalled(); expect(f.attached).toEqual([]);
  });

  it.each([{ aspect: "2:3" }, { provider: "unknown" }])("rejects invalid edit options %s", async (body) => {
    const f = fixture(); expect((await f.call(body)).status).toBe(400); expect(f.fetchImpl).not.toHaveBeenCalled();
  });

  it("cannot make an edit for an automated turn", async () => {
    const f = fixture(false); const result = await f.call({});
    expect(result).toEqual({ status: 403, body: { error: IMAGE_MESSAGES.notPerson } });
    expect(f.fetchImpl).not.toHaveBeenCalled(); expect(f.attached).toEqual([]);
  });

  it("aborts an edit when the tool connection closes", async () => {
    const f = fixture(); let started!: () => void;
    const ready = new Promise<void>((resolve) => { started = resolve; });
    f.fetchImpl.mockImplementationOnce((_url, init) => new Promise((_resolve, reject) => {
      init!.signal!.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })));
      started();
    }));
    const pending = f.call({}); await ready; f.res.emit("close");
    expect(await pending).toEqual({ status: 409, body: { error: "Image generation was cancelled" } });
    expect(f.attached).toEqual([]); expect(f.fetchImpl).toHaveBeenCalledTimes(1);
  });
});
