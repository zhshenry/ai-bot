import type { UiProgram } from "../../shared/intelligent-ui.ts";
import type { Task } from "./runtime.ts";
import { assert, dataFor, type Grant } from "./data.ts";
import { accepts, frame, validateState, type Control, type Frame, type Value } from "./validate.ts";

type Run = (task: Task) => Promise<Pick<Frame, "state" | "tree">>;
let worker: Worker | undefined;
let queue = Promise.resolve();

const schedule: Run = task => {
  const result = queue.then(() => new Promise<Pick<Frame, "state" | "tree">>((resolve, reject) => {
    const cold = !worker;
    worker ??= new Worker(new URL("./worker.ts", import.meta.url), {type: "module"});
    const fail = () => {
      clearTimeout(timer);
      worker?.terminate();
      worker = undefined;
      reject(new Error("计算中断，重试可恢复上次结果"));
    };
    const timer = setTimeout(fail, cold ? 4000 : 800);
    worker.onerror = fail;
    worker.onmessage = ({data}) => {
      clearTimeout(timer);
      if (worker) {
        worker.onmessage = null;
        worker.onerror = null;
      }
      if (data.error) reject(new Error(data.error));
      else resolve(data.output);
    };
    worker.postMessage(task);
  }));
  queue = result.then(() => {}, () => {});
  return result;
};

export function session(program: UiProgram, grant: Grant | undefined,
  show: (view: Frame) => void, error: (message: string) => void, run: Run = schedule, initial?: Value[]) {
  let current: Frame | undefined;
  let displayed: Frame | undefined;
  let active = true;
  let busy = false;
  const pending: {node: Control; value: Value}[] = [];
  async function compute(task: Omit<Task, "program">) {
    assert(active && program.version === 1, "程序版本不兼容");
    const output = await run({program, json: dataFor(program.binding, grant), ...task});
    assert(active, "交互已结束");
    return output;
  }
  async function drain() {
    if (busy || !active) return;
    busy = true;
    try {
      do {
        let state = current?.state ?? initial;
        const input = pending.shift();
        if (input && current) {
          const node = current.controls.get(input.node.path);
          assert(node && node.type === input.node.type && node.slot === input.node.slot &&
            node.p.label === input.node.p.label && accepts(node, input.value) &&
            (node.type !== "Button" || node.children.join("") === input.node.children.join("")), "控件已更新，请重新操作");
          if (node.slot !== undefined) {
            state = current.state.slice();
            state[node.slot] = input.value;
          } else {
            const {state: next} = await compute({state, event: {path: node.path, value: input.value}});
            state = validateState(next, program, current.state);
          }
        }
        const result = frame(await compute({state}), program, grant, state);
        current = result;
        if (!pending.length) {
          displayed = result;
          show(result);
        }
      } while (active && pending.length);
    } catch (e) {
      pending.length = 0;
      if (active) error(e instanceof Error ? e.message : "无法显示交互区");
    } finally { busy = false; }
  }
  return {
    render: drain,
    change(node: Control, value: Value) {
      if (!active || !accepts(node, value) || displayed?.controls.get(node.path) !== node) return;
      if (node.slot !== undefined && pending.at(-1)?.node === node) pending.pop();
      pending.push({node, value});
      void drain();
    },
    close() { active = false; pending.length = 0; },
  };
}
