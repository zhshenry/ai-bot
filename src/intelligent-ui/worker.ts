import { evaluate, type Task } from "./runtime.ts";

import GUEST from "./guest.txt?raw";
self.onmessage = async ({data}: MessageEvent<Task>) => {
  try {
    self.postMessage({output: await evaluate(GUEST, data)});
  } catch (e) {
    self.postMessage({error: e instanceof Error ? e.message : "计算失败"});
  }
};
