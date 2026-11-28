import { z } from "zod";
import { IMAGE_MAX_BYTES } from "./attachments.ts";
import { sniffRaster } from "./generated-image.ts";
import type { GeneratedImage } from "./image-generation.ts";

const responseSchema = z.object({
  code: z.string().optional(),
  output: z.object({ choices: z.array(z.object({ message: z.object({ content: z.array(z.object({ image: z.string().optional() })) }) })) }).optional(),
});
const REFUSED_BEFORE_START = new Set(["InvalidApiKey", "AccessDenied", "Arrearage", "Throttling", "Throttling.RateQuota", "Throttling.AllocationQuota"]);

export async function downloadBailianImage(body: unknown, fetchImpl: typeof fetch, signal: AbortSignal): Promise<GeneratedImage> {
  const parsed = responseSchema.safeParse(body);
  if (!parsed.success) throw new Error("Bailian returned an invalid image response");
  if (parsed.data.code) throw Object.assign(new Error("Bailian rejected image generation. Check the key, model and account balance."), { status: 502, neverStarted: REFUSED_BEFORE_START.has(parsed.data.code) });
  const raw = parsed.data.output?.choices[0]?.message.content.find((part) => part.image)?.image;
  let url: URL;
  try { url = new URL(raw ?? ""); } catch { throw new Error("Bailian returned no generated image"); }
  // DashScope returns signed OSS URLs; arbitrary gateway responses must never gain this download capability.
  if (url.protocol !== "https:" || url.username || url.password || url.hash || url.port || !/^dashscope-result(?:-[a-z0-9]+)*\.oss-[a-z0-9-]+\.aliyuncs\.com$/i.test(url.hostname)) {
    throw new Error("Bailian returned an unsupported image download address");
  }
  let response: Response;
  try { response = await fetchImpl(url.href, { headers: { accept: "image/png,image/jpeg,image/webp" }, redirect: "error", credentials: "omit", signal }); }
  catch { throw new Error("Could not download the generated Bailian image"); }
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    throw new Error("Could not download the generated Bailian image");
  }
  const reader = response.body?.getReader();
  if (!reader) throw new Error("Bailian returned empty image data");
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > IMAGE_MAX_BYTES) {
        await reader.cancel().catch(() => {});
        throw new Error("Bailian returned oversized image data");
      }
      chunks.push(value);
    }
  } catch { throw new Error("Could not read the generated Bailian image within the image size limit"); }
  finally { reader.releaseLock(); }
  const bytes = Buffer.concat(chunks, size);
  const mime = sniffRaster(bytes);
  if (!mime || mime === "image/gif") throw new Error("Bailian returned invalid image data; expected PNG, JPEG or WebP");
  return { bytes, mime };
}
