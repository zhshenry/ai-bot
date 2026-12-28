import { parentPort } from "node:worker_threads";
import variant from "@jitl/quickjs-singlefile-cjs-release-sync";
import { newQuickJSWASMModuleFromVariant } from "quickjs-emscripten-core";

const engine = await newQuickJSWASMModuleFromVariant(variant.default);

parentPort!.on("message", ({ code, operation, data, buffer, declaration }: {
  code: string; operation?: string; data: string; buffer: SharedArrayBuffer; declaration?: boolean;
}) => {
  const size = new Int32Array(buffer, 0, 1);
  let length = -1;
  try {
    const expression = declaration
      ? 'Array.isArray(adapter.operations) && adapter.operations.includes(' + JSON.stringify(operation) + ') ? [adapter(' + JSON.stringify(operation) + ', {})] : []'
      : operation === undefined
      ? 'typeof adapter === "function" && adapter.constructor === Function'
      : 'adapter(' + JSON.stringify(operation) + ',JSON.parse(' + JSON.stringify(data) + '))';
    // Each evaluation owns a fresh guest runtime. No host functions, loaders or handles are exposed.
    const script = '"use strict"; const adapter = (\n' + code + '\n); JSON.stringify(' + expression + ')';
    const deadline = performance.now() + 50;
    const result = engine.evalCode(script, {
      memoryLimitBytes: 16 * 1024 * 1024, maxStackSizeBytes: 256 * 1024,
      shouldInterrupt: () => performance.now() >= deadline,
    });
    if (typeof result === "string" && Buffer.byteLength(result) <= buffer.byteLength - 4)
      length = Buffer.from(buffer, 4).write(result);
  } catch {
    // A guest error can contain private input.
  } finally {
    Atomics.store(size, 0, length);
    Atomics.notify(size, 0);
  }
});
