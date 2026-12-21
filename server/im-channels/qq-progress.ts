import { redactSecretsInText } from "../redact.ts";
import type { QqActions } from "./qq.ts";

export function qqProgress(qq: QqActions, user: string, message: string, sequence: () => number, signal: AbortSignal, limit = 3000) {
  let text = "", index = 0, id: string | undefined, seq: number | undefined;
  let sending: Promise<void> | undefined, failed = false, done = false;
  const typing = setTimeout(() => {
    if (!signal.aborted && !index) void qq.typing(user, message, sequence()).catch(() => {});
  }, 1200);
  const flush = async (content: string, last: boolean) => {
    try { id = await qq.frame(user, message, seq ??= sequence(), index++, id, redactSecretsInText(content), last); }
    catch { failed = true; }
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  function stop() {
    done = true;
    clearTimeout(typing); clearTimeout(timer);
    signal.removeEventListener("abort", stop);
  }
  signal.addEventListener("abort", stop, { once: true });
  return {
    delta(value: string) {
      if (done || failed || !value || text.length >= limit) return;
      text += value.slice(0, limit - text.length);
      if (timer) return;
      timer = setTimeout(async () => {
        await sending;
        timer = undefined;
        if (!done && !failed && !signal.aborted && text.trim()) sending = flush(text, false);
      }, 750);
    },
    async finish(final: string) {
      stop();
      await sending;
      if (signal.aborted || failed || !id) return false;
      await flush(final, true);
      return !failed;
    },
    stop,
  };
}
