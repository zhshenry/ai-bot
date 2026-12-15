// Adapted from AI HUB-Huawei core/company-assistant/welink.js (MIT), copyright 2026 Claude Session Hub Contributors.
import { stripVTControlCharacters } from "node:util";
function qrImage(text) {
  let box, last;
  for (const line of text.split(/\r\n|\n|\r/)) {
    const border = /^\s*\+(-+)\+\s*$/.exec(line);
    if (border) {
      if (box?.rows.length && box.width === border[1].length) {
        last = box.rows;
        box = void 0;
      } else box = { width: border[1].length, rows: [] };
    } else if (box) {
      const row = /^\s*\|([ █▀▄]*)\|\s*$/.exec(line);
      if (!row || row[1].length > 256 || box.rows.length >= 128) box = void 0;
      else box.rows.push(row[1]);
    }
  }
  if (!last) return;
  const width = Math.max(...last.map((row) => row.length)), matrix = [];
  for (const line of last) {
    const cells = [...line.padEnd(width, " ")];
    matrix.push(cells.map((cell) => cell === "\u2588" || cell === "\u2580"), cells.map((cell) => cell === "\u2588" || cell === "\u2584"));
  }
  const top = matrix.findIndex((row) => row.some(Boolean));
  if (top < 0) return;
  let bottom = matrix.length - 1, left = width, right = -1;
  while (!matrix[bottom].some(Boolean)) bottom--;
  for (const row of matrix.slice(top, bottom + 1)) row.forEach((black, x) => {
    if (black) {
      left = Math.min(left, x);
      right = Math.max(right, x);
    }
  });
  const size = bottom - top + 1;
  if (size < 21 || size > 177 || (size - 21) % 4 !== 0 || right - left + 1 !== size) return;
  let path = "";
  matrix.slice(top, bottom + 1).forEach((row, y) => row.slice(left, right + 1).forEach((black, x) => {
    if (black) path += `M${x + 4} ${y + 4}h1v1h-1z`;
  }));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size + 8} ${size + 8}" width="${(size + 8) * 7}" height="${(size + 8) * 7}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="white"/><path fill="black" d="${path}"/></svg>`;
  return "data:image/svg+xml;base64," + Buffer.from(svg).toString("base64");
}
function welinkLoginOutput(raw) {
  const text = stripVTControlCharacters(raw).split(/\r\n|\n|\r/).filter((line) => !/^.*\[(?:WARN|WARNING|ERROR|INFO|DEBUG)\]\s*Telemetry\b/i.test(line)).join("\n");
  const errors = [
    [/Cannot connect to WeLink PC|WeLink PC (?:not running|verification timeout)|WebSocket Connect Timeout/i, "\u8BF7\u5148\u6253\u5F00\u5E76\u767B\u5F55\u672C\u673A WeLink \u684C\u9762\u7AEF\uFF0C\u518D\u91CD\u65B0\u751F\u6210\u4E8C\u7EF4\u7801\u3002"],
    [/QR\s+code[^\r\n]*(?:timed?\s*out|expired)|二维码[^\r\n]*(?:超时|过期)/i, "\u4E8C\u7EF4\u7801\u5DF2\u8FC7\u671F\uFF0C\u8BF7\u91CD\u65B0\u751F\u6210\u540E\u626B\u7801\u3002"],
    [/QR\s+code\s+request\s+failed|Failed to (?:parse|resolve)[^\r\n]*(?:QR|host)|Polling error|Could not connect to server|Failed to connect to[^\r\n]*proxy/i, "\u65E0\u6CD5\u5B8C\u6210\u4E8C\u7EF4\u7801\u8BF7\u6C42\uFF0C\u8BF7\u68C0\u67E5\u516C\u53F8\u7F51\u7EDC\u6216 VPN \u540E\u91CD\u8BD5\u3002"],
    [/sign\/nonce\/timestamp|invalid sign data|auth_sign_ws_failed/i, "\u672A\u80FD\u53D6\u5F97 WeLink \u5BA2\u6237\u7AEF\u7B7E\u540D\uFF0C\u8BF7\u786E\u8BA4\u672C\u673A\u5BA2\u6237\u7AEF\u5DF2\u767B\u5F55\u672C\u4EBA\u8D26\u53F7\u540E\u91CD\u8BD5\u3002"],
    [/credentials corrupted|Failed to parse credentials JSON|Credential decryption failed/i, "\u547D\u4EE4\u884C\u767B\u5F55\u4FE1\u606F\u635F\u574F\uFF0C\u8BF7\u6309\u547D\u4EE4\u884C\u63D0\u793A\u4FEE\u590D\u540E\u91CD\u65B0\u626B\u7801\u3002"]
  ];
  for (const [pattern, message] of errors) if (pattern.test(text)) return { phase: "error", message };
  const candidate = text.match(/open\s+this\s+URL[^\r\n]*[\r\n]+\s*(https:\/\/[^\s"<>]+)/i)?.[1] ?? text.match(/https:\/\/[^\s"<>]+/g)?.at(-1);
  let url;
  try {
    const parsed = new URL(candidate ?? "");
    if (parsed.protocol === "https:" && !parsed.username && !parsed.password && parsed.href.length <= 4096) url = parsed.href;
  } catch {
  }
  if (/Scan successful/i.test(text)) return { phase: "scanned", message: "\u5DF2\u626B\u7801\uFF0C\u8BF7\u5728\u624B\u673A\u4E0A\u786E\u8BA4\uFF0C\u6B63\u5728\u7B49\u5F85\u767B\u5F55\u5B8C\u6210\u3002" };
  const qr = qrImage(text);
  if (qr) return { phase: "waiting", message: "\u8BF7\u7528\u624B\u673A WeLink \u626B\u7801\uFF0C\u5E76\u5728\u624B\u673A\u4E0A\u786E\u8BA4\u767B\u5F55\u3002", qr, url };
  if (url) return { phase: "waiting", message: "\u53EF\u5728\u6D4F\u89C8\u5668\u4E2D\u6253\u5F00\u767B\u5F55\u9875\u626B\u7801\uFF0C\u6216\u4F7F\u7528\u547D\u4EE4\u884C\u7A97\u53E3\u767B\u5F55\u3002", url };
  if (/Waiting for scan|\uFFFD/i.test(text)) return { phase: "waiting", message: "\u4E8C\u7EF4\u7801\u672A\u80FD\u663E\u793A\uFF0C\u53EF\u6539\u7528\u6D4F\u89C8\u5668\u6216\u547D\u4EE4\u884C\u7A97\u53E3\u767B\u5F55\u3002" };
  return { phase: "requesting", message: "\u6B63\u5728\u83B7\u53D6 WeLink \u767B\u5F55\u4E8C\u7EF4\u7801\u2026" };
}
export {
  welinkLoginOutput
};
