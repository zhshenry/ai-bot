export const SILICONFLOW_SPEECH = {
  url: "https://api.siliconflow.cn/v1",
  model: "FunAudioLLM/CosyVoice2-0.5B",
  models: ["FunAudioLLM/CosyVoice2-0.5B"],
  voice: "alex",
  voices: ["alex", "benjamin", "charles", "david", "anna", "bella", "claire", "diana"],
} as const;

export const MINIMAX_SPEECH = {
  url: "https://api.minimax.cn/v1",
  model: "speech-2.8-hd",
  models: ["speech-2.8-hd", "speech-2.8-turbo", "speech-2.6-hd", "speech-2.6-turbo", "speech-02-hd", "speech-02-turbo"],
  voice: "male-qn-qingse",
  voices: [
    { id: "male-qn-qingse", label: "Young man", labelKey: "aiServices.minimax.youngMan" },
    { id: "male-qn-jingying", label: "Executive", labelKey: "aiServices.minimax.executive" },
    { id: "male-qn-daxuesheng", label: "College student", labelKey: "aiServices.minimax.student" },
    { id: "female-shaonv", label: "Young woman", labelKey: "aiServices.minimax.youngWoman" },
    { id: "female-yujie", label: "Confident woman", labelKey: "aiServices.minimax.confidentWoman" },
    { id: "female-chengshu", label: "Mature woman", labelKey: "aiServices.minimax.matureWoman" },
    { id: "female-tianmei", label: "Sweet woman", labelKey: "aiServices.minimax.sweetWoman" },
  ],
} as const;
import { normalizeImageGenerationUrl } from "./image-generation.ts";

export const QWEN_SPEECH = {
  url: "https://dashscope.aliyuncs.com/api/v1",
  model: "qwen3-tts-flash", models: ["qwen3-tts-flash"],
  voice: "Cherry", voices: ["Cherry", "Serena", "Ethan", "Chelsie"],
} as const;

export const DOUBAO_SPEECH = {
  url: "https://voice.cn-beijing.volces.com/api/v3",
  model: "doubao-seed-tts-3.0", models: ["doubao-seed-tts-3.0"],
  voice: "multi_female_tuanzi_v3_uranus_bigtts", voices: ["multi_female_tuanzi_v3_uranus_bigtts"],
} as const;

export const TENCENT_SPEECH = {
  url: "https://tts.tencentcloudapi.com",
  model: "1", models: ["1"], voice: "101001", voices: ["101001", "101002", "101003"],
} as const;

export function qwenSpeechUrl(value?: string): string {
  return normalizeImageGenerationUrl(value?.trim() || QWEN_SPEECH.url).replace(/\/services\/aigc\/multimodal-generation\/generation$/, "");
}

export function validQwenSpeechUrl(value: string): boolean {
  try { qwenSpeechUrl(value); return true; } catch { return false; }
}

