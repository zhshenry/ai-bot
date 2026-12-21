export default (operation, input) => {
  if (operation === "receive") {
    const { breaks, candidates } = input;
    const exact = candidates.indexOf("matched");
    const quote = exact === -1 ? candidates.indexOf("implicit") : exact;
    return { lines: breaks.map(gap => gap.replace(/\r\n/g, "\n").length), quote };
  }
  if (operation !== "reply") return null;
  const { layout, truncated } = input;
  if (!truncated) return [layout.length];
  const minimum = Math.ceil(layout.length * 0.8);
  const end = Math.max(layout.lastIndexOf("!"), layout.lastIndexOf("\n")) + 1;
  const word = layout.lastIndexOf(" ") + 1;
  return [end >= minimum ? end : word >= minimum ? word : layout.length];
}
