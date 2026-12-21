export default (operation, input) => {
  if (operation === "receive") {
    const lines = input.breaks.map(gap => gap.replace(/\r\n/g, "\n").length);
    return { lines, quote: -1 };
  }
  if (operation !== "reply") return null;
  const { layout, limit } = input;
  const cuts = [];
  let offset = 0;
  while (offset + limit < layout.length) {
    const window = layout.slice(offset, offset + limit);
    const minimum = Math.ceil(limit * 0.75);
    let cut = window.lastIndexOf("\n\n") + 2;
    if (cut < minimum) cut = window.lastIndexOf("\n") + 1;
    if (cut < minimum) cut = window.lastIndexOf("!") + 1;
    if (cut < minimum) cut = window.lastIndexOf(" ") + 1;
    offset += cut < minimum ? limit : cut;
    cuts.push(offset);
  }
  return [...cuts, layout.length];
}
