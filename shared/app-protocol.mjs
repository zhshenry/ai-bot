export const APP_SCHEME = "aibot";
export const APP_PROTOCOL = `${APP_SCHEME}:`;

/** Reads current app links and links copied from older workspaces; route owners validate their payload. */
export function canonicalAppLink(value) {
  if (typeof value !== "string") return null;
  const text = value.trim();
  return /^(?:aibot|openmausbot):\/\//i.test(text) ? text.replace(/^[^:]+:/, APP_PROTOCOL) : null;
}
