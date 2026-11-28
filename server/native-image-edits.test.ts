import { describe, expect, it, vi } from "vitest";
import { generateImage, type ImageCredentials } from "./image-generation.ts";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");
const reference = { bytes: PNG, mime: "image/jpeg" };
const data = `data:image/png;base64,${PNG.toString("base64")}`;
const cfg = (provider: "seedream" | "bailian" | "siliconflow", model?: string): ImageCredentials => ({
  imageGen: { primary: { provider, model }, seedreamKey: "seedream-secret", bailianKey: "bailian-secret", siliconflowKey: "siliconflow-secret", key: "other-key" },
});
const inline = () => Response.json({ data: [{ b64_json: PNG.toString("base64") }] });
const signed = (provider: "bailian" | "siliconflow") => provider === "bailian"
  ? Response.json({ output: { choices: [{ message: { content: [{ image: "https://dashscope-result-sh.oss-cn-shanghai.aliyuncs.com/edited.png" }] } }] } })
  : Response.json({ images: [{ url: "https://sc-maas-fixture.oss-cn-shanghai.aliyuncs.com/edited.png" }] });

describe("native image editing", () => {
  it.each([undefined, "16:9"] as const)("sends Seedream a private inline reference and requested shape %s", async (aspect) => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValueOnce(inline());
    const result = await generateImage(cfg("seedream", "ep-selected-model"), { prompt: "make the sky blue", aspect, edit: { image: reference } }, { fetchImpl });
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe("https://ark.cn-beijing.volces.com/api/v3/images/generations");
    expect(init?.headers).toEqual({ authorization: "Bearer seedream-secret", "content-type": "application/json" });
    expect(JSON.parse(String(init?.body))).toEqual({ model: "ep-selected-model", prompt: "make the sky blue", image: data, size: aspect ? "2816x1584" : "2K", response_format: "b64_json", watermark: false, stream: false });
    expect(result).toMatchObject({ bytes: PNG, provider: "seedream", model: "ep-selected-model", usedFallback: false });
  });

  it.each([undefined, "9:16"] as const)("sends Bailian image before instruction and preserves input shape unless %s is requested", async (aspect) => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValueOnce(signed("bailian")).mockResolvedValueOnce(new Response(PNG));
    await generateImage(cfg("bailian"), { prompt: "change the shirt", aspect, edit: { image: reference } }, { fetchImpl });
    expect(JSON.parse(String(fetchImpl.mock.calls[0]![1]?.body))).toEqual({ model: "qwen-image-2.0-pro", input: { messages: [{ role: "user", content: [{ image: data }, { text: "change the shirt" }] }] }, parameters: { ...(aspect ? { size: "1536*2688" } : {}), n: 1, watermark: false } });
    expect(fetchImpl.mock.calls[0]![1]?.headers).toEqual({ authorization: "Bearer bailian-secret", "content-type": "application/json" });
    expect(new Headers(fetchImpl.mock.calls[1]![1]?.headers).has("authorization")).toBe(false);
    expect(fetchImpl.mock.calls[1]![1]?.credentials).toBe("omit");
  });

  it.each(["Qwen/Qwen-Image-Edit", "Qwen/Qwen-Image-Edit-2509", "Kwai-Kolors/Kolors"])("uses the exact selected SiliconFlow editing model %s", async (model) => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValueOnce(signed("siliconflow")).mockResolvedValueOnce(new Response(PNG));
    const result = await generateImage(cfg("siliconflow", model), { prompt: "add a cloud", edit: { image: reference } }, { fetchImpl });
    expect(JSON.parse(String(fetchImpl.mock.calls[0]![1]?.body))).toEqual({ model, prompt: "add a cloud", image: data, ...(model === "Kwai-Kolors/Kolors" ? { image_size: "1024x1024" } : {}) });
    expect(fetchImpl.mock.calls[0]![1]?.headers).toEqual({ authorization: "Bearer siliconflow-secret", "content-type": "application/json" });
    expect(new Headers(fetchImpl.mock.calls[1]![1]?.headers).has("authorization")).toBe(false);
    expect(result.model).toBe(model);
  });

  it("refuses an editing-only model without a reference before billing", async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    await expect(generateImage(cfg("siliconflow", "Qwen/Qwen-Image-Edit-2509"), { prompt: "a cloud" }, { fetchImpl })).rejects.toThrow("requires a reference image");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("refuses an unsupported SiliconFlow shape before billing", async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    await expect(generateImage(cfg("siliconflow", "Qwen/Qwen-Image-Edit"), { prompt: "a cloud", aspect: "16:9", edit: { image: reference } }, { fetchImpl })).rejects.toThrow("does not accept an aspect ratio");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("does not silently substitute a different model for text-only Qwen-Image", async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    await expect(generateImage(cfg("siliconflow"), { prompt: "a cloud", edit: { image: reference } }, { fetchImpl })).rejects.toThrow("Choose an editing model");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it.each(["seedream", "bailian", "siliconflow"] as const)("does not discard an unsupported markup for %s", async (provider) => {
    const fetchImpl = vi.fn<typeof fetch>();
    await expect(generateImage(cfg(provider, provider === "siliconflow" ? "Kwai-Kolors/Kolors" : undefined), { prompt: "a cloud", edit: { image: reference, markup: reference } }, { fetchImpl })).rejects.toThrow("markup PNG requires GPT-Image-2.6");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it.each([Buffer.from("not an image"), Buffer.concat([PNG, Buffer.alloc(10 * 1024 * 1024)])])("rejects invalid or oversized references before any provider call", async (bytes) => {
    const fetchImpl = vi.fn<typeof fetch>();
    await expect(generateImage(cfg("seedream"), { prompt: "x", edit: { image: { bytes, mime: "image/png" } } }, { fetchImpl })).rejects.toThrow("reference must be");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("falls back only before editing starts, using the same reference", async () => {
    const config = cfg("seedream"); config.imageGen!.fallback = { provider: "bailian" };
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response("", { status: 429 })).mockResolvedValueOnce(signed("bailian")).mockResolvedValueOnce(new Response(PNG));
    const result = await generateImage(config, { prompt: "x", edit: { image: reference } }, { fetchImpl });
    expect(result).toMatchObject({ provider: "bailian", usedFallback: true });
    expect(JSON.parse(String(fetchImpl.mock.calls[1]![1]?.body)).input.messages[0].content[0]).toEqual({ image: data });
  });

  it("does not repeat a billed edit when downloading the result fails", async () => {
    const config = cfg("bailian"); config.imageGen!.fallback = { provider: "seedream" };
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValueOnce(signed("bailian")).mockResolvedValueOnce(new Response("", { status: 503 }));
    await expect(generateImage(config, { prompt: "x", edit: { image: reference } }, { fetchImpl })).rejects.toThrow();
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});
