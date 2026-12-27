import { describe, expect, it } from "vitest";
import { heldOut, pilot, remaining, data } from "./cases.ts";
import { components, prompt } from "./prompt.ts";
import { score } from "./score.ts";
import { bindingCases } from "./binding-cases.ts";
import { requestText } from "./p0b-prompt.ts";

const sample = 'function Trial(){const [n,setN]=useState(1);return <Text>{n}</Text>}';
const wrap = (src: string, header = "") => ["说明", "", "```aibot-ui" + header, src, "```"].join("\n");

describe("REL029 generation scoring", () => {
  it("keeps the binding retest separate and demonstrates only the granted reference", () => {
    const all = [...pilot, ...remaining, ...heldOut, ...bindingCases];
    expect(new Set(all.map(t => t.id)).size).toBe(40);
    expect(new Set(all.map(t => t.question)).size).toBe(40);
    expect(bindingCases.filter(t => t.expectUi)).toHaveLength(6);
    for (const t of bindingCases) {
      const message = requestText(t.question, t.ref);
      expect(message).not.toContain(t.check);
      const examples = message.split("\n").filter(line => line.startsWith("```aibot-ui "));
      expect(examples).toHaveLength(1);
      if (t.ref) {
        expect(examples[0]).toContain(`data="${t.ref}"`);
        expect(message).toContain("function Panel({data})");
        expect(message).toContain(JSON.stringify(data[t.ref]));
      } else expect(examples[0]).not.toContain("data=");
      if (t.ref === "offices") expect(message).toContain("纽约=America/New_York");
    }
    expect(() => requestText("资料", "__proto__")).toThrow();
  });
  it("separates the pilot, main and held-out cases without putting answers into the prompt", () => {
    const all = [...pilot, ...remaining, ...heldOut];
    expect(new Set(all.map(c => c.id)).size).toBe(30);
    expect([pilot,remaining,heldOut].map(set => [set.length, set.filter(t => t.expectUi).length])).toEqual([[5,4],[15,8],[10,6]]);
    for (const c of all) {
      expect(prompt(c)).toContain(c.question);
      expect(prompt(c)).not.toContain(c.check);
      if (c.ref) expect(data[c.ref]).toBeTruthy();
    }
    expect(Object.keys(components)).toHaveLength(13);
  });
  it("counts only direct assistant fences, including a truncated attempt", () => {
    const answer = wrap(sample);
    expect(score(pilot[0], answer)).toMatchObject({ intro: true, triggered: true, blocks: [{ errors: [] }] });
    for (const ordinary of ["````markdown\n" + answer + "\n````", answer.replace("aibot-ui","jsx"), answer.split("\n").map(x => "> "+x).join("\n")]) {
      expect(score(pilot[0], ordinary).triggered).toBe(false);
    }
    expect(score(pilot[0], answer.slice(0,-3)).blocks[0].errors).toContain("unclosed");
  });
  it("reports syntax, state scope, component and prop errors without running code", () => {
    const issues = (src: string) => score(pilot[0], wrap(src)).blocks[0].errors;
    expect(issues("function Root(){return <Box>}").join()).toContain("syntax:");
    expect(issues("function Root(){return <Trial/>}" + sample)).toContain("state-scope");
    expect(issues(sample.replace("const [n", "if (true) return null; const [n"))).toContain("state-after-return");
    expect(issues('function Root(){return <Box><Metric foo="x"/><MadeUp/></Box>}')).toEqual(expect.arrayContaining(["prop:Metric.foo","missing:Metric.value","component:MadeUp"]));
    expect(issues("throw Error();"+sample)).toEqual([]);
  });
  it("separates the metadata reference from Table bindings", () => {
    const t = pilot[1];
    const src = 'function Grid({data}) {return <Table datasetRef="wrong" filters={[]} pageSize={20}/> }';
    expect(score(t,wrap(src)).blocks[0].errors).toEqual(["table-ref","ref"]);
    expect(score(t,wrap(src.replace("wrong",t.ref!), ' data="orders_q3"')).blocks[0].errors).toEqual([]);
  });
});
