export type BrowserReadingResult = "unverified" | "notOpened" | "unknown" | "forbidden" | "failedDocument" | "preview" | "supplement" | "original";
export type BrowserDispatch = "notOpened" | "dispatched" | "unknown";
export type BrowserDocumentFailure = { status: number; empty?: true };

export function postPage(address: string) {
  let url: URL;
  try { url = new URL(address); } catch { return; }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return;
  if (url.hostname === "platform.twitter.com" && url.pathname === "/embed/Tweet.html") {
    const ids = url.searchParams.getAll("id");
    if (ids.length === 1 && /^\d{1,24}$/.test(ids[0]!)) return { id: ids[0]!, preview: true };
  }
  if (/^(?:www\.)?(?:x|twitter)\.com$/.test(url.hostname)) {
    const id = /^\/(?:[\w]{1,32}|i\/web)\/status\/(\d{1,24})\/?$/.exec(url.pathname)?.[1];
    if (id) return { id, preview: false };
  }
}

export function previewAt(address: string, tabs: readonly { tabId: string; url: string; active: boolean }[]) {
  const page = postPage(address);
  const active = tabs.find(tab => tab.active);
  if (!page?.preview || !active || active.url !== address || tabs.filter(tab => tab.active).length !== 1) return;
  const originals = tabs.filter(tab => {
    const candidate = postPage(tab.url);
    return !tab.active && candidate && !candidate.preview && candidate.id === page.id && !/[?#]/.test(tab.url);
  });
  return { active, original: originals.length === 1 ? originals[0] : undefined };
}
