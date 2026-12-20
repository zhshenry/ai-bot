import { createHash } from "node:crypto";

const fingerprint = (value: unknown) => createHash("sha256").update(JSON.stringify(value) ?? "").digest("hex");

export class BrowserProgress {
  #last = "";
  #count = 0;
  #failures = new Map<string, number>();

  check(operation: string | undefined, input: Record<string, unknown>, request: string) {
    const key = fingerprint([operation,input]);
    const mutates = /_(click|type|fill|check|select|upload|press|eval|drag|dialog|dialog_accept|dialog_dismiss|batch)$/.test(operation ?? "");
    if (mutates && /^(?:你)?(?:为什么停了|怎么停了|怎么不动了|进度如何|现在什么进度|什么情况|为什么不继续了)[呢吗啊？?。\s]*$/.test(request.trim())) {
      return { reason: "用户在询问进展。请先解释停在哪里、已执行的操作、尚未核实的结果和下一步，等待明确的继续指令。" };
    }
    if ((this.#failures.get(key) ?? 0) >= 2 || this.#count >= 3 && this.#last.startsWith(key)) {
      return { reason: "重复操作没有获得新证据。停止尝试，报告当前结果、所有受影响的记录和阻塞原因，不得换脚本重试。" };
    }
    return { record: (result: unknown) => {
      const attempt = key + fingerprint(result);
      this.#count = this.#last === attempt ? this.#count + 1 : 1;
      this.#last = attempt;
      if (result && typeof result === "object" && ("ok" in result && result.ok === false || "isError" in result && result.isError)) {
        this.#failures.set(key,(this.#failures.get(key) ?? 0) + 1);
      } else this.#failures.delete(key);
    } };
  }
}
