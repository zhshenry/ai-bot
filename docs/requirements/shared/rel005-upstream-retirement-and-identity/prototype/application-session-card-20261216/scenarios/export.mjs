import { build } from "esbuild";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const target = resolve(".aibot-scratch/verify-evidence/session-scenarios-20261216");
const bundle = await build({
  entryPoints: [resolve(here, "review.tsx")],
  bundle: true, minify: true, write: false, platform: "browser",
  target: "chrome120", format: "iife", jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"', "import.meta.env.DEV": "false" },
  loader: { ".png": "dataurl", ".svg": "dataurl", ".woff2": "dataurl" },
  alias: { "@": resolve("src") }, outfile: "design.js",
});
const script = bundle.outputFiles.find(f => f.path.endsWith(".js")).text;
const css = readFileSync(resolve(here, "review.css"), "utf8");
const font = readFileSync("node_modules/@fontsource-variable/geist/files/geist-latin-wght-normal.woff2").toString("base64");
const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'">
<title>AI Bot · 应用会话场景图册</title>
<style>@font-face{font-family:Geist;src:url(data:font/woff2;base64,${font});font-weight:100 900}${css}</style>
</head><body><div id="root"></div><script>${script.replaceAll(/<\/script/gi, "<\\/script")}</script></body></html>`;
mkdirSync(target, { recursive: true });
writeFileSync(resolve(target, "session-gallery.html"), html);
console.log("Offline gallery", target, Buffer.byteLength(html));
