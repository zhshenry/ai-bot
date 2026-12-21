export default (operation, input) => {
  if (operation === "receive") {
    const lines = input.breaks.map(gap => {
      const normalized = gap.replace(/\r\n/g, "\n");
      const explicit = normalized.replace(/\|/g, "");
      return explicit.length || normalized.length;
    });
    return { lines, quote: -1 };
  }
  if (operation !== "reply") return null;
  const { layout, limit } = input;
  const cuts = [];
  let offset = 0;
  while (layout.length - offset > limit) {
    const window = layout.slice(offset, offset + limit);
    let cut = Math.max(window.lastIndexOf("!"), window.lastIndexOf("\n")) + 1;
    if (cut < limit * 0.8) cut = window.lastIndexOf(" ") + 1;
    offset += cut < limit * 0.8 ? limit : cut;
    cuts.push(offset);
  }
  return [...cuts, layout.length];
}
