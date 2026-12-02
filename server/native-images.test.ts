import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BAILIAN_IMAGE_URL, IMAGE_DEFAULT_MODELS, SEEDREAM_IMAGE_URL } from "../shared/image-generation.ts";
import { avatarImageStatus } from "./avatar-image.ts";
import { DATA_DIR, loadConfig, parseConfigPatch, saveConfig } from "./config.ts";
import { stripWorkspaceCredentialEnv } from "./credential-env.ts";
import { generateImage, imageGenerationReady, type ImageAspect, type ImageCredentials } from "./image-generation.ts";
import { testImageProvider } from "./routes/image-settings.ts";
import { workspaceCredentials } from "./credential-store.ts";
import { providerCredentialScope } from "./provider-credentials.ts";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");
const IMAGE_URL = "https://dashscope-result-sh.oss-cn-shanghai.aliyuncs.com/fixture.png?Expires=123&Signature=fixture-signature";
const config = (provider: "seedream" | "bailian"): ImageCredentials => ({ imageGen: { primary: { provider }, seedreamKey: "fixture-seedream-key", bailianKey: "fixture-bailian-key" } });
const inlineImage = () => Response.json({ data: [{ b64_json: PNG.toString("base64") }] });
const bailianImage = (image = IMAGE_URL) => Response.json({ output: { choices: [{ message: { content: [{ image }] } }] } });
afterEach(() => vi.unstubAllEnvs());

describe("native image providers", () => {
  it.each(["seedream", "bailian"] as const)("requires a dedicated %s image key", async (provider) => {
    const cfg: ImageCredentials = { imageGen: { primary: { provider }, key: "openai-key", customApiKey: "custom-key", geminiKey: "gemini-key" } };
    expect(imageGenerationReady(cfg)).toBe(false);
    const fetchImpl = vi.fn<typeof fetch>();
    await expect(generateImage(cfg, { prompt: "owl" }, { fetchImpl })).rejects.toThrow("API key");
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(imageGenerationReady(config(provider))).toBe(true);
    expect(avatarImageStatus(config(provider)).primary.model).toBe(IMAGE_DEFAULT_MODELS[provider]);
    expect(JSON.stringify(avatarImageStatus(config(provider)))).not.toContain("fixture-");
  });

  it.each([["1:1", "2048x2048"], ["16:9", "2816x1584"], ["9:16", "1584x2816"]] as const)("maps Seedream aspect %s to supported dimensions", async (aspect, size) => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(inlineImage());
    const generated = await generateImage(config("seedream"), { prompt: "一只猫头鹰", aspect }, { fetchImpl });
    expect(generated.bytes).toEqual(PNG);
    expect(generated.provider).toBe("seedream");
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe(`${SEEDREAM_IMAGE_URL}/images/generations`);
    expect(JSON.parse(String(init?.body))).toEqual({ model: IMAGE_DEFAULT_MODELS.seedream, prompt: "一只猫头鹰", size, response_format: "b64_json", stream: false, watermark: false });
    expect(init?.headers).toMatchObject({ authorization: "Bearer fixture-seedream-key" });
    expect(init?.redirect).toBe("error");
  });

  it("accepts a configured Ark endpoint and endpoint model ID without reusing another key", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(inlineImage());
    const cfg = config("seedream"); cfg.imageGen = { ...cfg.imageGen, seedreamUrl: "https://ark.example.test/api/v3", primary: { provider: "seedream", model: "ep-custom-endpoint" } };
    await generateImage(cfg, { prompt: "owl" }, { fetchImpl });
    expect(fetchImpl.mock.calls[0]![0]).toBe("https://ark.example.test/api/v3/images/generations");
    expect(JSON.parse(String(fetchImpl.mock.calls[0]![1]?.body)).model).toBe("ep-custom-endpoint");
  });

  it.each([["1:1", "2048*2048"], ["16:9", "2688*1536"], ["9:16", "1536*2688"]] as const)("maps Bailian aspect %s and downloads its output without credentials", async (aspect: ImageAspect, size) => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValueOnce(bailianImage()).mockResolvedValueOnce(new Response(PNG));
    const cfg = config("bailian"); cfg.imageGen!.bailianUrl = "https://workspace.cn-beijing.maas.aliyuncs.com/api/v1";
    const generated = await generateImage(cfg, { prompt: "一只猫头鹰", aspect }, { fetchImpl });
    expect(generated.bytes).toEqual(PNG);
    expect(generated.mime).toBe("image/png");
    expect(fetchImpl.mock.calls[0]![0]).toBe("https://workspace.cn-beijing.maas.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation");
    expect(JSON.parse(String(fetchImpl.mock.calls[0]![1]?.body))).toEqual({ model: IMAGE_DEFAULT_MODELS.bailian,
      input: { messages: [{ role: "user", content: [{ text: "一只猫头鹰" }] }] }, parameters: { size, n: 1, watermark: false } });
    expect(fetchImpl.mock.calls[0]![1]?.headers).toMatchObject({ authorization: "Bearer fixture-bailian-key" });
    const [url, init] = fetchImpl.mock.calls[1]!;
    expect(url).toBe(IMAGE_URL);
    expect(new Headers(init?.headers).has("authorization")).toBe(false);
    expect(new Headers(init?.headers).has("cookie")).toBe(false);
    expect(init?.credentials).toBe("omit");
    expect(init?.redirect).toBe("error");
  });

  it.each([
    "http://127.0.0.1/private.png", "https://127.0.0.1/private.png", "http://169.254.169.254/metadata",
    "https://dashscope-result-sh.oss-cn-shanghai.aliyuncs.com.attacker.test/image.png",
    "https://attacker.test/image.png", "https://user:password@dashscope-result-sh.oss-cn-shanghai.aliyuncs.com/image.png",
    "https://dashscope-result-sh.oss-cn-shanghai.aliyuncs.com:444/image.png", `${IMAGE_URL}#fragment`,
  ])("refuses a provider-returned address outside the signed OSS contract: %s", async (url) => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValueOnce(bailianImage(url));
    await expect(generateImage(config("bailian"), { prompt: "owl" }, { fetchImpl })).rejects.toThrow("unsupported image download address");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("keeps arbitrary compatible image APIs restricted to inline base64", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ data: [{ url: IMAGE_URL }] }));
    await expect(generateImage({ imageGen: { primary: { provider: "custom", model: "painter" }, customUrl: "https://images.example.test/v1" } }, { prompt: "owl" }, { fetchImpl })).rejects.toThrow("b64_json");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("does not expose failed download URLs, response bodies or credentials", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValueOnce(bailianImage()).mockRejectedValueOnce(new Error(IMAGE_URL + " fixture-bailian-key"));
    await expect(generateImage(config("bailian"), { prompt: "owl" }, { fetchImpl })).rejects.toThrow("Could not download the generated Bailian image");
    fetchImpl.mockReset().mockResolvedValueOnce(Response.json({ error: "fixture-seedream-key" }, { status: 401 }));
    await expect(generateImage(config("seedream"), { prompt: "owl" }, { fetchImpl })).rejects.toThrow("Seedream image generation failed (HTTP 401");
  });

  it("rejects oversized downloads and non-image payloads", async () => {
    const cancel = vi.fn();
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValueOnce(bailianImage()).mockResolvedValueOnce(new Response(new ReadableStream({ pull(controller) { controller.enqueue(new Uint8Array(11 * 1024 * 1024)); }, cancel })));
    await expect(generateImage(config("bailian"), { prompt: "owl" }, { fetchImpl })).rejects.toThrow("size limit");
    expect(cancel).toHaveBeenCalled();
    fetchImpl.mockReset().mockResolvedValueOnce(bailianImage()).mockResolvedValueOnce(new Response("<html>not an image</html>"));
    await expect(generateImage(config("bailian"), { prompt: "owl" }, { fetchImpl })).rejects.toThrow("invalid image data");
  });

  it("keeps native failures and downloads on the selected supplier", async () => {
    const cfg = config("seedream"); Object.assign(cfg.imageGen!, { fallback: { provider: "bailian" } });
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response("key rejected", { status: 401 })).mockResolvedValueOnce(bailianImage()).mockResolvedValueOnce(new Response(PNG));
    await expect(generateImage(cfg, { prompt: "owl" }, { fetchImpl })).rejects.toThrow("HTTP 401");
    expect(fetchImpl).toHaveBeenCalledOnce();
    cfg.imageGen!.primary = { provider: "bailian" }; Object.assign(cfg.imageGen!, { fallback: { provider: "seedream" } });
    fetchImpl.mockReset().mockResolvedValueOnce(bailianImage()).mockRejectedValueOnce(new Error("download failed"));
    await expect(generateImage(cfg, { prompt: "owl" }, { fetchImpl })).rejects.toThrow("download");
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("recognizes a native pre-start business refusal without exposing its message", async () => {
    const cfg = config("bailian"); Object.assign(cfg.imageGen!, { fallback: { provider: "seedream" } });
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ code: "InvalidApiKey", message: "fixture-bailian-key" })).mockResolvedValueOnce(inlineImage());
    await expect(generateImage(cfg, { prompt: "owl" }, { fetchImpl })).rejects.toThrow("Bailian rejected image generation");
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  it("cancels a download without starting a second billable generation", async () => {
    const controller = new AbortController();
    const cfg = config("bailian"); Object.assign(cfg.imageGen!, { fallback: { provider: "seedream" } });
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValueOnce(bailianImage()).mockImplementationOnce((_url, init) => new Promise((_resolve, reject) => init!.signal!.addEventListener("abort", () => reject(init!.signal!.reason), { once: true })));
    const pending = generateImage(cfg, { prompt: "owl" }, { fetchImpl, signal: controller.signal });
    const check = expect(pending).rejects.toThrow("cancelled");
    await vi.waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(2)); controller.abort(); await check;
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("checks native connection configuration without claiming authentication or generating a billable image", async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    expect(await testImageProvider(config("seedream"), "seedream", fetchImpl)).toEqual({ ok: true, check: "configuration" });
    expect(await testImageProvider(config("bailian"), "bailian", fetchImpl)).toEqual({ ok: true, check: "configuration" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe("native image credential persistence", () => {
  it("encrypts separate keys, preserves the other supplier, and clears a key when its destination changes", () => {
    saveConfig({ imageGen: { primary: { provider: "seedream" }, seedreamKey: "fixture-seedream-key", bailianKey: "fixture-bailian-key" } });
    const disk = readFileSync(join(DATA_DIR, "config.json"), "utf8");
    const oldBailianKey = JSON.parse(disk).imageGen.bailianKey as string;
    expect(disk).not.toContain("fixture-seedream-key"); expect(disk).not.toContain("fixture-bailian-key");
    expect(loadConfig().imageGen?.seedreamKey).toBe("fixture-seedream-key");
    saveConfig({ imageGen: { bailianUrl: "https://workspace.ap-southeast-1.maas.aliyuncs.com/api/v1" } });
    expect(loadConfig().imageGen?.bailianKey).toBe("");
    expect(loadConfig().imageGen?.seedreamKey).toBe("fixture-seedream-key");
    expect(() => workspaceCredentials(DATA_DIR).read(oldBailianKey, providerCredentialScope("imageGen", "bailianKey", {}))).toThrow();
    saveConfig({ imageGen: { seedreamUrl: SEEDREAM_IMAGE_URL } });
    expect(loadConfig().imageGen?.seedreamKey).toBe("fixture-seedream-key");
  });

  it("normalizes native addresses, rejects unsafe addresses and model fields containing native keys", () => {
    const patch = parseConfigPatch({ imageGen: { bailianUrl: `${BAILIAN_IMAGE_URL}/services/aigc/multimodal-generation/generation` } });
    expect(patch.imageGen?.bailianUrl).toBe(BAILIAN_IMAGE_URL);
    expect(() => parseConfigPatch({ imageGen: { seedreamUrl: "https://user:password@example.test/api/v3" } })).toThrow();
    expect(() => saveConfig({ imageGen: { seedreamKey: "fixture-native-secret", primary: { provider: "seedream", model: "fixture-native-secret" } } })).toThrow("API key");
  });

  it("clears a running environment credential when a direct config save changes its destination", () => {
    vi.stubEnv("AI_BOT_BAILIAN_IMAGE_KEY", "fixture-environment-key");
    saveConfig({ imageGen: { bailianUrl: BAILIAN_IMAGE_URL, bailianKey: "fixture-stored-key" } });
    expect(loadConfig().imageGen?.bailianKey).toBe("fixture-environment-key");
    saveConfig({ imageGen: { bailianUrl: "https://new-workspace.cn-beijing.maas.aliyuncs.com/api/v1" } });
    expect(process.env.AI_BOT_BAILIAN_IMAGE_KEY).toBeUndefined();
    expect(loadConfig().imageGen?.bailianKey).toBe("");
  });

  it("removes both new credentials from engine child environments", () => {
    const env = { AI_BOT_SEEDREAM_IMAGE_KEY: "seedream", ai_bot_bailian_image_key: "bailian", PUBLIC: "keep" };
    stripWorkspaceCredentialEnv(env); expect(env).toEqual({ PUBLIC: "keep" });
  });
});
