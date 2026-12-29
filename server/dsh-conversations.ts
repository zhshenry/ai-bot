import { isAbsolute, resolve } from "node:path";
import { parseDocument } from "yaml";
import type { NativeConversationQuery, NativeHistory } from "./native-conversations.ts";
import { nativeCliEnvironment } from "./native-cli-environment.ts";
import { execCli, killCliTree, resolveCli, spawnCli } from "./procs.ts";
import { SPAWNED_PROXIES } from "./proxy-paths.ts";
import { nativeSessionTitleFields } from "./native-session-mapping.ts";

export function dshPersistenceConfig(contents: string, home: string) {
  const document = parseDocument(contents, { customTags: [{ tag: "tag:yaml.org,2002:js", resolve: (expression: string) => ({ expression }) }] });
  if (document.errors.length) throw new Error("DSH returned an invalid profile configuration.");
  const entries = document.toJS();
  if (!Array.isArray(entries)) throw new Error("DSH did not return its composed profile tree.");
  const backends = entries.filter(row => row?.name?.startsWith("@deepseek-ai/dsh-session-persistence-") && row.disabled !== true);
  if (backends.length !== 1 || backends[0].name !== "@deepseek-ai/dsh-session-persistence-jsonl" || backends[0].disabled) throw new Error("This DSH persistence configuration is not supported for local history.");
  const config = backends[0].config ?? {}, root = config.root;
  const path = typeof root === "string" && isAbsolute(root) ? root
    : root?.expression === "dshHomePath('sessions')" || root?.expression === 'dshHomePath("sessions")' ? resolve(home, "sessions") : undefined;
  const compression = config.compression ?? "zstd";
  if (!path || !["zstd", "none"].includes(compression)) throw new Error("DSH history needs a verified absolute JSONL root and encoding.");
  return { root: path, compression: compression as "zstd" | "none" };
}

export async function readDshConversations(cli: string, environment: Record<string, string>, home: string,
  query: NativeConversationQuery, signal: AbortSignal): Promise<NativeHistory | undefined> {
  const env = { ...nativeCliEnvironment(environment), DSH_HOME: home }, launch = resolveCli(cli, [], env);
  const entry = launch.args.find(arg => isAbsolute(arg) && /[/\\]@deepseek-ai[/\\](?:dsh-desktop-host[/\\]lib[/\\]cli|dsh[/\\]lib[/\\]bin)\.js$/i.test(arg));
  if (!entry) return undefined;
  signal.throwIfAborted();
  const titleFields = nativeSessionTitleFields(query.application);
  const output = await new Promise<string>((resolve, reject) => execCli(cli, ["--profile", "acp", "--dump-config"], {
    env, cwd: home, signal, timeout: 15_000, maxBuffer: 2 * 1024 * 1024,
  }, (error, out) => error ? reject(new Error("DSH could not describe the connected profile's history source.")) : resolve(out)));
  const config = dshPersistenceConfig(output, home);
  const child = spawnCli(launch.command, ["--max-old-space-size=384", ...(entry.includes(".asar") ? ["--expose-internals"] : []), SPAWNED_PROXIES.dshHistory], {
    env: { ...env, ...launch.env }, cwd: home, stdio: ["pipe", "pipe", "pipe"],
  });
  let result = "", bytes = 0;
  try {
    return await new Promise<NativeHistory | undefined>((resolve, reject) => {
      const abort = () => reject(new Error("DSH history reading was cancelled."));
      const timer = setTimeout(() => reject(new Error("DSH history reading exceeded its deadline.")), 30_000);
      const cleanup = () => { clearTimeout(timer); signal.removeEventListener("abort", abort); };
      signal.addEventListener("abort", abort, { once: true });
      if (signal.aborted) { cleanup(); abort(); return; }
      child.stderr.resume();
      child.stdout.setEncoding("utf8");
      child.stdout.on("data", (chunk: string) => {
        bytes += Buffer.byteLength(chunk);
        if (bytes > 1024 * 1024) { cleanup(); reject(new Error("DSH history exceeds the output budget.")); return; }
        result += chunk;
      });
      child.once("error", () => { cleanup(); reject(new Error("DSH could not start its read-only history helper.")); });
      child.stdin.on("error", () => { cleanup(); reject(new Error("DSH history query could not be delivered.")); });
      child.once("close", () => {
        cleanup();
        try {
          const data = JSON.parse(result);
          if (data.code === "unsupported-version" && query.action === "list") { resolve(undefined); return; }
          if (!data.ok || !data.result || data.result.source !== "saved-native-log") throw new Error();
          resolve(data.result);
        } catch { reject(new Error("DSH local history is unsupported, changed, corrupt or outside its read budget. No session was changed.")); }
      });
      child.stdin.end(JSON.stringify({ entry, ...config, query, titleFields }));
    });
  } finally { await killCliTree(child); }
}
