export const QWEN_LIVE = {
  url: "wss://dashscope.aliyuncs.com/api-ws/v1/realtime",
  model: "qwen3.5-omni-flash-realtime",
  models: ["qwen3.5-omni-flash-realtime", "qwen3.8-omni-flash-realtime"],
  voice: "Tina", voices: ["Tina"],
} as const;

export const DOUBAO_LIVE = {
  url: "wss://openspeech.bytedance.com/api/v3/realtime/dialogue",
  model: "1.2.1.1", models: ["1.2.1.1", "2.2.0.0"],
  voice: "zh_female_vv_jupiter_bigtts",
  voices: ["zh_female_vv_jupiter_bigtts", "zh_female_xiaohe_jupiter_bigtts", "zh_male_yunzhou_jupiter_bigtts", "zh_male_xiaotian_jupiter_bigtts"],
} as const;

/** Qwen regional and workspace WebSocket endpoints; no credentials or query string are stored in the address. */
export function qwenLiveUrl(value?: string): string | null {
  try {
    const url = new URL(value?.trim() || QWEN_LIVE.url);
    if (url.protocol !== "wss:" || url.username || url.password || url.port || url.search || url.hash
      || !(url.hostname === "dashscope.aliyuncs.com" || url.hostname === "dashscope-intl.aliyuncs.com" || /^[a-z0-9-]+\.(cn-beijing|ap-southeast-1)\.maas\.aliyuncs\.com$/.test(url.hostname))
      || url.pathname.replace(/\/$/, "") !== "/api-ws/v1/realtime") return null;
    return url.href.replace(/\/$/, "");
  } catch { return null; }
}
