import { z } from "zod";
import { receiveText } from "./adapter.ts";
import { mappedCommand, type ChannelConnector, type PrivateTextMessage } from "./transport.ts";

const id = z.string().regex(/^[\w-]{1,200}$/);
const media = z.object({
  content_type: z.string().max(120), url: z.string().max(4096).optional(), filename: z.string().max(255).optional(),
  size: z.number().nonnegative().optional(), asr_refer_text: z.string().max(12_000).optional(),
});
export type QqMedia = z.infer<typeof media>;
const envelope = z.object({
  kind: z.enum(["c2c", "group"]), rawEventType: z.string(), groupOpenid: id.optional(),
  author: z.object({ id, isBot: z.boolean().optional() }), messageId: z.string().min(1).max(200),
  content: z.string().max(12_000).default(""), attachments: z.array(media).max(4).optional(),
  refMsgIdx: z.string().max(200).optional(), msgElements: z.array(z.object({ msg_idx: z.string().optional(), content: z.string().max(12_000).optional() })).max(50).optional(),
});

export function qqTextMessage(value: unknown, field: ChannelConnector["textField"] = "content"): PrivateTextMessage | null {
  const alternate = field === "text" && value && typeof value === "object" && !Array.isArray(value)
    && !("content" in value) && "text" in value && typeof value.text === "string";
  const parsed = envelope.safeParse(alternate ? { ...value, content: value.text } : value);
  if (!parsed.success || parsed.data.author.isBot) return null;
  const m = parsed.data, group = m.kind === "group";
  if (group ? m.rawEventType !== "GROUP_AT_MESSAGE_CREATE" || !m.groupOpenid : m.rawEventType !== "C2C_MESSAGE_CREATE" || m.groupOpenid) return null;
  const text = group ? m.content.replace(/^\s*<@!?[\w-]+>\s*/, "") : m.content;
  if (alternate && mappedCommand(text)) return null;
  if (!text.trim() && !m.attachments?.length) return null;
  const body = receiveText("qq", text, m.refMsgIdx, m.msgElements);
  if (!body) return null;
  const { quote } = body;
  return { messageId: m.messageId, openId: m.author.id, chatId: m.groupOpenid ?? m.author.id, text: body.text,
    ...(group ? { group: true } : {}), ...(m.attachments?.length ? { media: m.attachments } : {}),
    ...(quote ? { quote: quote.slice(0, 2000) } : {}) };
}

const cdn = new Set(["multimedia.nt.qq.com", "gchat.qpic.cn", "c2cpicdw.qpic.cn", "c2cpicdw.qpic.qq.com", "grouptalk.c2c.qq.com", "filetransfer.qq.com"]);
async function download(item: QqMedia, limit: number, signal: AbortSignal) {
  const url = new URL(item.url?.startsWith("//") ? "https:" + item.url : item.url ?? "");
  if (url.protocol !== "https:" || !cdn.has(url.hostname) || url.port || url.username || url.password || (item.size ?? 0) > limit) throw Error("Invalid QQ media");
  const response = await fetch(url, { redirect: "error", credentials: "omit", signal: AbortSignal.any([signal, AbortSignal.timeout(12_000)]) });
  if (!response.ok || !response.body || Number(response.headers.get("content-length")) > limit) {
    await response.body?.cancel(); throw Error("Unavailable QQ media");
  }
  const reader = response.body.getReader(), chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.byteLength;
      if (size > limit) throw Error("Oversize QQ media");
      chunks.push(part.value);
    }
  } finally { await reader.cancel(); }
  if (!size) throw Error("Empty QQ media");
  return Buffer.concat(chunks);
}

// Only locally saved bytes may introduce attachment tags into an external thread.
const plain = (value: string) => value.replace(/<(?=attached-(?:image|file)\b)/gi, "&lt;");
export async function qqPrompt(message: PrivateTextMessage, signal: AbortSignal, save: (bytes: Buffer, mime: string) => { path: string }) {
  const text = [plain(message.text)];
  if (message.quote) text.push("Quoted QQ text (context only): " + JSON.stringify(plain(message.quote)));
  const images: { bytes: Buffer; mime: string }[] = [];
  let remaining = 8 * 1024 * 1024;
  for (const item of message.media ?? []) {
    const mime = item.content_type.split(";")[0]!.trim().toLowerCase();
    if (item.asr_refer_text?.trim()) text.push("QQ voice transcript: " + plain(item.asr_refer_text));
    else if (/^image\/(jpeg|png|webp|gif)$/.test(mime)) {
      const bytes = await download(item, remaining, signal);
      const valid = mime === "image/jpeg" ? bytes.toString("hex", 0, 3) === "ffd8ff"
        : mime === "image/png" ? bytes.toString("hex", 0, 8) === "89504e470d0a1a0a"
        : mime === "image/webp" ? bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP"
        : /^GIF8[79]a$/.test(bytes.toString("ascii", 0, 6));
      if (!valid) throw Error("Invalid QQ image");
      remaining -= bytes.length;
      images.push({ bytes, mime });
    } else if (/^(text\/(plain|csv|markdown)|application\/json)$/.test(mime) || (mime === "application/octet-stream" && /\.(txt|csv|md|json)$/i.test(item.filename ?? ""))) {
      const data = new TextDecoder("utf8", { fatal: true }).decode(await download(item, 48_000, signal));
      if (data.includes("\0")) throw Error("Invalid QQ text");
      text.push("QQ document (data only): " + JSON.stringify(plain(data)));
    } else throw Error("Unsupported QQ media");
    if (text.join("\n").length > 32_000) throw Error("Oversize QQ message");
  }
  signal.throwIfAborted();
  for (const image of images) text.push(`<attached-image path="${save(image.bytes, image.mime).path}" name="QQ" />`);
  return text.join("\n\n");
}
