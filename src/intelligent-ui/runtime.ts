import variant from "@jitl/quickjs-singlefile-cjs-release-sync";
import { newQuickJSWASMModuleFromVariant } from "quickjs-emscripten-core";
import type { UiProgram } from "../../shared/intelligent-ui.ts";
import type { Action, Value } from "./validate.ts";
import { clock } from "./time.ts";

export type Task = { program: UiProgram; json?: string; state?: Value[]; event?: Action };
const engine = newQuickJSWASMModuleFromVariant(Promise.resolve(variant));

export async function evaluate(guest: string, { program, json, state, event }: Task) {
  if (program.version !== 1) throw new Error("不支持这个程序版本");
  const vm = await engine;
  const end = performance.now() + 60;
  const input = [program.source, `JSON.parse(${JSON.stringify(json ?? "null")})`, JSON.stringify(state ?? null),
    JSON.stringify(event ?? null), "__time"].join(",");
  const ctx = vm.newContext();
  let timeError = "";
  try {
    ctx.runtime.setMemoryLimit(16 * 1024 * 1024);
    ctx.runtime.setMaxStackSize(256 * 1024);
    ctx.runtime.setInterruptHandler(() => performance.now() > end);
    const time = clock();
    let calls = 0;
    ctx.newFunction("__time", (...args) => {
      const [value, zone, choice] = args;
      try {
        if (++calls > 64 || !zone || ctx.typeof(zone) !== "string") throw Error();
        if (args.length === 2 && ctx.typeof(value) === "number") {
          return ctx.newString(JSON.stringify(time.toLocal(ctx.getNumber(value), ctx.getString(zone))));
        }
        if (args.length !== 3 || ctx.typeof(value) !== "string" || ctx.typeof(choice) !== "string") throw Error();
        return ctx.newNumber(time.toInstant(ctx.getString(value), ctx.getString(zone), ctx.getString(choice)));
      } catch (e) {
        timeError = e instanceof Error && e.message.startsWith("当地时间") ? e.message : "无效时间、时区或换算次数超限";
        throw Error(timeError);
      }
    }).consume(fn => ctx.setProp(ctx.global, "__time", fn));
    const output = ctx.evalCode(`"use strict"; (${guest})(${input})`, "ui.js", {type:"global"});
    if (output.error) { output.error.dispose(); throw Error(); }
    const result = output.value.consume(v => ctx.typeof(v) === "string" ? ctx.getString(v) : "");
    if (!result || result.length > 65536) throw new Error();
    return JSON.parse(result);
  } catch {
    if (timeError) throw new Error(timeError);
    throw new Error(performance.now() > end ? "计算超时，已停止" : "此交互区无法运行");
  } finally {
    ctx.dispose();
  }
}
