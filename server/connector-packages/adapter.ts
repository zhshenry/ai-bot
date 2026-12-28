import { Worker } from "node:worker_threads";
import type { ConnectorId } from "../../shared/connector-packages.ts";
import { resolveProxy } from "../proxy-paths.ts";
import { activeConnector } from "./runtime.ts";

const limit = 1024 * 1024;
let runner: Worker | undefined;

function evaluate(code: string, operation?: string, input?: unknown, declaration = false): unknown {
  const data = JSON.stringify(input ?? null);
  if (!code.trim() || Buffer.byteLength(code) > 32768 || Buffer.byteLength(data) > limit || (operation?.length ?? 0) > 128)
    throw new Error("Invalid connector input");
  const timeout = runner ? 350 : 5000;
  if (!runner) {
    const worker = new Worker(resolveProxy("connector-adapter.worker"), {
      env: {}, execArgv: [], resourceLimits: { maxOldGenerationSizeMb: 48 },
    });
    worker.on("error", () => { if (runner === worker) runner = undefined; });
    worker.on("exit", () => { if (runner === worker) runner = undefined; });
    worker.unref();
    runner = worker;
  }
  const buffer = new SharedArrayBuffer(4 + limit);
  const size = new Int32Array(buffer, 0, 1);
  runner.postMessage({ code, operation, data, buffer, declaration });
  if (Atomics.wait(size, 0, 0, timeout) === "timed-out") {
    void runner.terminate();
    runner = undefined;
    throw new Error("Connector timed out");
  }
  const length = Atomics.load(size, 0);
  if (length < 1 || length > limit) throw new Error("Invalid connector result");
  return JSON.parse(Buffer.from(buffer, 4, length).toString());
}

export function validateAdapter(code: string) {
  if (evaluate(code) !== true) throw new Error("Expected connector function");
}

export function runAdapterCode(code: string, operation: string, input: unknown): unknown {
  return evaluate(code, operation, input);
}

export function adapterDeclaration(code: string, operation: string): unknown {
  const result = evaluate(code, operation, {}, true);
  if (!Array.isArray(result) || result.length > 1) throw new Error("Invalid connector declaration");
  return result[0];
}

export function hasAdapter(id: ConnectorId): boolean {
  return !!activeConnector(id)?.adapter;
}

export function runAdapter(id: ConnectorId, operation: string, input: unknown): unknown {
  const connector = activeConnector(id);
  if (connector === null) throw new Error("Connector paused");
  if (connector?.adapter) return runAdapterCode(connector.adapter, operation, input);
}
