import { z } from "zod";
import { IMAGE_MAX_BYTES } from "./attachments.ts";
import { sniffRaster } from "./generated-image.ts";
import type { GeneratedImage } from "./image-generation.ts";

const schema = z.object({ images: z.array(z.object({ url: z.string() })).min(1) });

export async function downloadSiliconFlowImage(body: unknown, fetchImpl: typeof fetch, signal: AbortSignal): Promise<GeneratedImage> {
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new Error("SiliconFlow returned no generated image");
  let url: URL;
  try { url = new URL(parsed.data.images[0]!.url); } catch { throw new Error("SiliconFlow returned an invalid image address"); }
  // SiliconFlow's official examples use sf-maas OSS objects; signed downloads never receive the API credential.
  if (url.protocol !== "https:" || url.username || url.password || url.port || url.hash
    || !(/^(?:sf|sc)-maas-[a-z0-9-]+\.oss-[a-z0-9-]+\.aliyuncs\.com$/i.test(url.hostname)
      || /^(?:[a-z0-9-]+\.)*siliconflow\.cn$/i.test(url.hostname))) throw new Error("SiliconFlow returned an unsupported image address");
  let response: Response;
  try { response = await fetchImpl(url.href, { redirect: "error", credentials: "omit", signal }); }
  catch { throw new Error("Could not download the SiliconFlow image"); }
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    throw new Error("Could not download the SiliconFlow image");
  }
  const reader = response.body?.getReader();
  if (!reader) throw new Error("SiliconFlow returned empty image data");
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > IMAGE_MAX_BYTES) throw new Error("image exceeds size limit");
      chunks.push(value);
    }
  } catch { throw new Error("Could not read the SiliconFlow image within the image size limit"); }
  finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
  const bytes = Buffer.concat(chunks, size), mime = sniffRaster(bytes);
  if (!mime || mime === "image/gif") throw new Error("SiliconFlow returned invalid image data");
  return { bytes, mime };
}
