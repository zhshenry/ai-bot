import { describe, expect, it } from "vitest";
import type { UiAnswer, UiProgram } from "../../shared/intelligent-ui.ts";
import { basic, compile, names, parseAnswer } from "./compile.ts";

const first = (answer: UiAnswer) => answer.blocks?.find(b => b.kind === "interactive");
const fence = (source: string, header = 'title="试算"') => '```aibot-ui ' + header + '\n' + source + '\n```';
const panel = (jsx: string) => "function Panel(){return " + jsx + "}";
const sample = fence(panel("<Text>完成</Text>"));
const grant = { ref: "result", revision: "v1" };

describe("intelligent reply projection", () => {
  it("hides split headers and only compiles after an actual closing line", () => {
    for (const delimiter of ["```", "````", "~~~"]) {
      const chunk = "正文\r\n" + sample.replaceAll("```", delimiter).replaceAll("\n", "\r\n");
      const stream = { final: false, compiled: new Map<string, UiProgram>() };
      for (let i = 1; i <= chunk.length; ++i) {
        const answer = parseAnswer(chunk.slice(0, i), undefined, names, stream);
        expect(answer.text).not.toMatch(/aibot-ui|function|<Text>/);
        expect(first(answer)?.program).toBeUndefined();
      }
      const pending = first(parseAnswer(chunk, undefined, names, stream));
      expect(pending).toMatchObject({pending: true, title: "试算"});
      const shown = first(parseAnswer(chunk + "\n", undefined, names, stream));
      expect(shown?.program?.version).toBe(1);
      expect(shown?.blockId).toBe(pending?.blockId);
      const complete = parseAnswer(chunk + "\n结论", undefined, names, {...stream, final: true});
      expect(first(complete)?.program).toBe(shown?.program);
      expect(complete.text).toBe("正文\n\n结论");
      expect(complete.blocks?.map(b => b.kind)).toEqual(["markdown", "interactive", "markdown"]);
    }
  });

  it("keeps example fences inert, including nested examples", () => {
    for (const doc of ["````markdown\n" + sample + "\n````", sample.replace(/^/gm, "> "),
        "- " + sample.replaceAll("\n", "\n  "), sample.replace("aibot-ui", "jsx")]) {
      expect(first(parseAnswer(doc))).toBeUndefined();
      expect(parseAnswer(doc).text).toBe(doc);
    }
  });

  it("keeps only prose on cancellation, duplicate tool output and unsupported input", () => {
    const stream = {final: true, compiled: new Map<string, UiProgram>(), textOnly: true};
    for (const chunk of [sample, sample.slice(0,-1), sample.replace("aibot-ui", "AIBOT-UI")]) {
      const answer = parseAnswer("正文\n" + chunk, undefined, names, stream);
      expect(answer.text).toBe("正文");
      expect(first(answer)).toBeUndefined();
    }
    expect(stream.compiled.size).toBe(0);
    expect(first(parseAnswer(sample.slice(0, -1)))?.issue).toMatch(/未完成/);
    expect(first(parseAnswer(sample.replace("```aibot-ui", "````aibot-ui")))?.program).toBeUndefined();
    expect(first(parseAnswer(sample.replace("试算", '试算" data="a" data="a')))?.program).toBeUndefined();
    expect(first(parseAnswer(sample.replace("试算", '试算" title="a')))?.program).toBeUndefined();
  });

  it("caps executable blocks and preserves the prose after them", () => {
    const answer = parseAnswer("前\n" + (sample + "\n").repeat(7) + "后");
    expect(answer.blocks?.filter(b => b.kind === "interactive")).toHaveLength(4);
    expect(answer.text).toBe("前\n\n后");
  });
});

describe("intelligent reply compilation", () => {
  it("lowers JSX, React boilerplate and stateless children to a sandbox factory", () => {
    const compiled = compile('import React, {useMemo} from "react"; export default function Root(){' +
      'const [n,setN]=React.useState(3); function twice(v){return 2*v}' +
      'function Card({value}){return <span>{value}</span>}' +
      'return <div><Card value={useMemo(()=>twice(n),[n])}/>' +
      '<Slider value={n} onChange={v=>setN(v)}/></div>}');
    expect(compiled.slots).toBe(1);
    expect(compiled.source).toContain("__h(Slider");
    expect(compiled.source).toContain("onChange: setN");
    expect(compiled.source).not.toMatch(/import |export |<div>/);
    const shadow = compile('function Root(){const [n,setN]=useState(2);' +
      'function Child({setN}){return <Slider value={n} onChange={v=>setN(v)}/>}' +
      'return <Child setN={v=>setN(v+1)}/> }');
    expect(shadow.source).toContain("v => setN(v)");
  });

  it("rejects unsafe capabilities, unstable state, unsupported headers and unbounded output", () => {
    for (const body of ["if(true){const [n,setN]=useState(1)}", "function Child(){const [n,setN]=useState(1)}",
        "if(false)return null; const [n,setN]=useState(1)", "const s=useState", "Math.random()", "new Date()",
        "fetch('')", "import('react')", "postMessage('')", "require('fs')", "return <Box {...props}/>"]) {
      expect(() => compile("function Root(){" + body + ";return <Box/>}")).toThrow();
    }
    for (const source of ["/** @jsx custom */" + panel("<Box/>"), panel("<Unknown/>"),
        panel('<Chart type="line" formatter={fn}/>'), panel('<Slider value={1} value={2}/>'),
        " ".repeat(16001), "function A(){} function B(){}",
        "function Root(){" + Array.from({length:17}, (_,i) => "const [x"+i+",s"+i+"]=useState(1);").join("") + "return <Box/>}"]) {
      expect(() => compile(source)).toThrow();
    }
  });

  it("uses only the declared grant, including its revision when reusing a compiled answer", () => {
    const stream = {final:true, compiled:new Map<string,UiProgram>()};
    const raw = fence(panel('<Table datasetRef="result" filters={[]} decimals={{amount:2}}/>'), 'data="result"');
    const parse = (binding?: UiProgram["binding"]) => first(parseAnswer(raw, binding, names, stream))?.program;
    expect(parse(grant)?.binding).toEqual(grant);
    expect(parse({...grant,revision:"v2"})?.binding?.revision).toBe("v2");
    expect(parse({...grant,sourceMessageId:"m2"})?.binding?.sourceMessageId).toBe("m2");
    expect(parse()).toBeUndefined();
    expect(parse({...grant,ref:"sales:1"})).toBeUndefined();
    for (const ref of ["document","sales:1"]) {
      expect(() => compile(panel('<Table datasetRef="' + ref + '"/>'), {...grant,ref})).toThrow("缺少数据授权");
    }
    expect(() => compile(panel('<Table datasetRef="other"/>'), grant)).toThrow();
    expect(() => compile(panel("<Text>{data.value}</Text>"))).toThrow();
  });

  it("permits aggregate metrics and semantic scatter plots without exposing raw chart configuration", () => {
    const metric = '<Metric label="平均" datasetRef="result" filters={[]} aggregate={{op:"avg", column:"金额"}}/>';
    const chart = '<Chart type="scatter" data={[{x:1,y:4}]} xKey="x" yKey="y"/>';
    const program = compile(panel("<Row>" + metric + chart + "</Row>"), grant);
    expect(program.source).toContain("__h(Metric");
    expect(program.source).toContain("__h(Chart");
    expect(() => compile(panel(metric))).toThrow();
    expect(() => compile(panel(metric.replace("result","other")), {...grant,ref:"other"})).toThrow();
    expect(() => compile(panel(metric.replace("<Metric", "<Metric value={123}")), grant)).toThrow();
    expect(() => compile(panel(chart.replace("<Chart", "<Chart options={{}}")))).toThrow();
    const partial = compile(panel('<Box><Slider/><Metric value={1}/>' + chart + '</Box>'), undefined, basic);
    expect(partial.omittedChart).toBe(true);
    expect(partial.source).not.toContain("__h(Chart");
  });
});
