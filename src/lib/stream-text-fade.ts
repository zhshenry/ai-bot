/** CSS highlights leave React's text nodes, Markdown structure and selection offsets intact. */
export function fadeStreamTail(root: HTMLElement | null) {
  if (!root || !globalThis.CSS?.highlights || typeof Highlight === "undefined" ||
      matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  const layers = Array.from({ length: 8 }, (_, i) => {
    const name = `reply-ink-${i}`;
    const existing = CSS.highlights.get(name);
    if (existing) return existing;
    const layer = new Highlight();
    CSS.highlights.set(name, layer);
    return layer;
  });
  const active = new Set<{ range: StaticRange; start: number; layer?: Highlight }>();
  let frame = 0;
  function paint() {
    const now = performance.now();
    for (const piece of active) {
      const layer = layers[Math.max(0, Math.floor((now - piece.start) / 36))];
      if (piece.layer === layer && layer) continue;
      piece.layer?.delete(piece.range);
      if (layer && root?.contains(piece.range.startContainer)) {
        layer.add(piece.range);
        piece.layer = layer;
      } else active.delete(piece);
    }
    frame = active.size ? requestAnimationFrame(paint) : 0;
  }

  function reveal(target: Node, prefix: string) {
    const text = target.textContent;
    if (!text?.startsWith(prefix) || text.length === prefix.length ||
        !target.parentElement?.closest("p, li") || target.parentElement.closest("pre, code, table, .katex")) return;
    const added = text.slice(prefix.length);
    const parts = added.length > 180 ? [added] : added.match(/[\p{Script=Han}，。！？、；：]{1,3}|[^\p{Script=Han}，。！？、；：]+/gu) ?? [];
    let offset = prefix.length;
    const now = performance.now();
    for (const [index, part] of parts.entries()) {
      const range = new StaticRange({ startContainer: target, startOffset: offset, endContainer: target, endOffset: offset + part.length });
      active.add({ range, start: now + index * Math.min(32, 120 / parts.length) });
      offset += part.length;
    }
  }

  const observer = new MutationObserver(records => {
    for (const { target, oldValue, addedNodes } of records) {
      if (oldValue) reveal(target, oldValue);
      for (const node of addedNodes) {
        if (node.nodeType === Node.TEXT_NODE && node.previousSibling) reveal(node, "");
      }
    }
    if (active.size && !frame) paint();
  });
  observer.observe(root, { subtree: true, childList: true, characterData: true, characterDataOldValue: true });
  return () => {
    observer.disconnect();
    cancelAnimationFrame(frame);
    for (const piece of active) piece.layer?.delete(piece.range);
  };
}
