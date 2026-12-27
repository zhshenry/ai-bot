import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { spawn } from "node:child_process";
import { build } from "esbuild";
import { generate, model, ready } from "./live.ts";
import { examples, holdoutExamples } from "./samples.ts";

const address = "127.0.0.1:43729";
const origin = "http://" + address;
const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const sharedStyles = read("../../../../../src/styles.css").match(
  /^\[data-skin="(?:daylight|midnight)"\]\s*\{[^}]*\}|^@supports \(appearance: base-select\) \{[\s\S]*?^\}/gm
);
const assets = new Map<string, [string, string | Uint8Array]>([
  ["/", ["text/html", read("index.html")]],
  ["/mark.png", ["image/png", readFileSync(new URL("../../../../../public/app-icon-192.png", import.meta.url))]],
  ["/samples", ["application/json", JSON.stringify({examples: examples(), held: [...holdoutExamples("binding"), ...holdoutExamples()], model, ready})]],
]);
const bundle = await build({absWorkingDir: import.meta.dirname, entryPoints: ["app.tsx", "worker.ts"], outdir: ".",
  platform: "browser", bundle: true, write: false, jsx: "automatic", minify: true, external: ["fs"],
  define: {GUEST: JSON.stringify(read("guest.txt"))}, loader: {".woff2": "dataurl"}});
for (const file of bundle.outputFiles) {
  assets.set("/" + basename(file.path), file.path.endsWith(".css") ?
    ["text/css", sharedStyles?.join("\n") + "\n" + file.text] : ["text/javascript", file.contents]);
}

let busy = false;
const server = createServer(async (req, res) => {
  res.setHeader("Content-Security-Policy", "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self'; font-src data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  const fail = (code: number) => res.writeHead(code).end();
  if (req.headers.host !== address || (req.headers.origin && req.headers.origin !== origin)) return fail(403);
  const asset = assets.get(req.url ?? "");
  if (req.method === "GET" && asset) {
    res.writeHead(200, {"Content-Type": asset[0] + "; charset=utf-8"}).end(asset[1]);
    return;
  }
  if (req.url !== "/ask" || req.method !== "POST") return fail(404);
  if (req.headers.origin !== origin || req.headers["content-type"] !== "application/json") return fail(403);
  if (!ready) return fail(503);
  const abort = new AbortController();
  res.on("close", () => abort.abort());
  let question: string, ref: string | undefined;
  try {
    let body = "";
    req.setEncoding("utf8");
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 12000) return fail(413);
    }
    const input = JSON.parse(body);
    question = input.question;
    ref = input.useOrders ? "orders_q3" : input.ref;
    if (typeof question !== "string" || !question.trim() || question.length > 2000 ||
        typeof input.useOrders !== "boolean" || (input.ref !== undefined &&
        (input.useOrders || !["terms","notice","release","offices"].includes(input.ref)))) return fail(400);
  } catch { return fail(400); }
  if (busy) return fail(429);
  busy = true;
  try {
    const result = await generate(question.trim(), ref, AbortSignal.any([abort.signal, AbortSignal.timeout(90000)]));
    res.writeHead(200, {"Content-Type": "application/json; charset=utf-8"}).end(JSON.stringify(result));
  } catch { fail(502); } finally { busy = false; }
});

function open() {
  spawn("explorer.exe", [origin], {windowsHide: true});
}
server.on("error", async (error: NodeJS.ErrnoException) => {
  if (error.code === "EADDRINUSE" && process.argv.includes("--open")) {
    const config = await fetch(origin + "/samples", {redirect: "error", signal: AbortSignal.timeout(2500)}).then(r => r.json());
    if (config.model === model && config.examples?.[0]?.id === "work-1") return open();
  }
  throw error;
});
server.listen(43729, "127.0.0.1", () => {
  console.log(origin);
  if (process.argv.includes("--open")) open();
});
