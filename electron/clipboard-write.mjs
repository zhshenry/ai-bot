export const CLIPBOARD_TEXT_MAX_CHARS = 10_000_000;

export function writeClipboardText(clipboard, text) {
  if (typeof text !== "string" || !text.trim() || text.length > CLIPBOARD_TEXT_MAX_CHARS) return false;
  try {
    clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

const escapeHtml = value => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
const formula = /^(?![+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$)\s*[=+\-@]/i;

// The local renderer can supply cell data, never markup for the system clipboard.
export function tableFormats(rows) {
  const width = rows?.[0]?.length;
  if (!Array.isArray(rows) || !width || rows.length * width > 500_000) return;
  const html = [], text = [];
  let size = 0;
  for (const row of rows) {
    if (!Array.isArray(row) || row.length !== width) return;
    const tag = html.length ? "td" : "th";
    const cells = [], values = [];
    for (const cell of row) {
      if (!Array.isArray(cell?.parts)) return;
      const align = ["left", "right", "center"].includes(cell.align) ? ' align="' + cell.align + '"' : "";
      let raw = "", rich = "";
      for (const part of cell.parts) {
        if (typeof part?.text !== "string" || (part.href !== undefined && typeof part.href !== "string")) return;
        raw += part.text;
        const label = escapeHtml(part.text).replace(/\r\n?|\n/g, "<br>");
        rich += /^https?:\/\/[^\s]+$/i.test(part.href ?? "") ? '<a href="' + escapeHtml(part.href) + '">' + label + "</a>" : label;
      }
      const prefix = formula.test(raw) ? "'" : "";
      const plain = prefix + raw;
      values.push(/[\t\r\n"]/.test(plain) ? '"' + plain.replaceAll('"', '""') + '"' : plain);
      cells.push("<" + tag + align + ">" + prefix + rich + "</" + tag + ">");
      size += rich.length + raw.length + 32;
      if (size > CLIPBOARD_TEXT_MAX_CHARS) return;
    }
    html.push("<tr>" + cells.join("") + "</tr>");
    text.push(values.join("\t"));
  }
  return { html: "<table><thead>" + html.shift() + "</thead><tbody>" + html.join("") + "</tbody></table>", text: text.join("\r\n") };
}

export function writeClipboardTable(clipboard, rows) {
  try {
    const formats = tableFormats(rows);
    if (!formats) return false;
    clipboard.write(formats);
    return true;
  } catch {
    return false;
  }
}
