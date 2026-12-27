import { fromMarkdown } from "mdast-util-from-markdown";

type Root = ReturnType<typeof fromMarkdown>;
type Node = Root["children"][number];
type Inline = Extract<Node, {type: "paragraph"}>["children"][number];

export function trialOverview(text: string, question: string) {
  if (!text.includes("|") || /表|明细|列出|逐项|逐条|\btable\b/i.test(question)) return;
  if (text.match(/^\|[ :|-]+\|\r?$/gm)?.length !== 1 || /风险|警告|注意事项/.test(text)) return;
  let lead: string | undefined;
  for (const n of fromMarkdown(text).children) {
    if (n.type !== "paragraph" || !n.position) continue;
    const paragraph = text.slice(n.position.start.offset, n.position.end.offset);
    if (/初始结果|默认结果/.test(paragraph) && paragraph.length <= 180 && /\d/.test(paragraph)) lead = paragraph;
    if (!lead || !/^\|.+\|\r?\n\|[ :|-]+\|\r?\n/.test(paragraph)) continue;
    const steps = paragraph.split(/\r?\n/).slice(2).map(row => Number(/^\|\s*(\d+)\s*\|/.exec(row)?.[1]));
    if (steps.length >= 3 && steps.every((v,i) => v === steps[0] + i)) return {lead, steps};
  }
}

// CommonMark can leave **结论。**后文 as literal text when the closing marks touch a Han character.
export function presentMarkdown(maxLength = Infinity) {
  return (tree: Root, file: {value: unknown}) => {
    let limit = maxLength;
    const source = String(file.value);
    function split(n: Inline): Inline[] {
      if (n.type !== "text" || !n.position || !n.value.includes("**") ||
          source.slice(n.position.start.offset, n.position.end.offset) !== n.value) return [n];
      const out: Inline[] = [];
      let at = 0;
      for (const m of n.value.matchAll(/(?<!\*)\*\*([^\s*][^*\n]*[，。；：！？、）》」】])\*\*(?=\p{Script=Han})/gu)) {
        if (m.index > at) out.push({type: "text", value: n.value.slice(at, m.index)});
        out.push({type: "strong", children: [{type: "text", value: m[1]}]});
        at = m.index + m[0].length;
      }
      if (!at) return [n];
      if (at < n.value.length) out.push({type: "text", value: n.value.slice(at)});
      return out;
    }
    function visit(n: Root | Node) {
      if (n.type === "paragraph" || n.type === "heading" || n.type === "tableCell") {
        n.children = n.children.flatMap(split);
      }
      if ("children" in n) {
        for (let i = 0; i < n.children.length; i++) {
          if (limit <= 0) { n.children.splice(i); break; }
          visit(n.children[i]);
        }
      } else if (n.type === "text" || n.type === "code" || n.type === "inlineCode") {
        n.value = n.value.slice(0, limit);
        limit -= n.value.length;
      }
    }
    visit(tree);
  };
}
