import { expect, it } from "vitest";
import { beginReply } from "./reply.ts";

const fence = '```aibot-ui title="产能"\nfunction Size(){return <Metric label="装配量" value={170}/>;}\n```';
const raw = "按当前效率能装配 170 台。\n" + fence + "\n还可调整。";

it("offers one matching example and separates a local adjustment from a submitted answer", () => {
  const turn = beginReply(undefined, () => true);
  expect(turn.prompt).toContain("show_widget");
  expect(turn.prompt).toContain("show_html");
  expect(turn.prompt).toContain("NO tool lookup");
  expect(turn.prompt).not.toContain('data="result"');
  const example = turn.prompt.slice(turn.prompt.indexOf("```aibot-ui"));
  expect(turn.project("example", example, true, false)?.blocks?.[0]).toMatchObject({program:{version:1}});
});

it("keeps partially streamed source private and only executes the completed block on the client", () => {
  const turn = beginReply(undefined, () => true);
  const [line, ...rest] = raw.split("\n");
  expect(turn.project("1", line + "\n`", false, false)?.text).toBe(line);
  const partial = turn.project("1", rest.join("\n").slice(1, -10), false, false);
  expect(partial?.blocks?.[1]).toMatchObject({kind:"interactive", pending:true});
  const streamed = turn.project("1", raw.slice(-10), false, false);
  const final = turn.project("1", raw, true, false);
  expect(streamed).toEqual(final);
  expect(final?.blocks?.[1]).toMatchObject({kind:"interactive", program:{version:1}});
  expect(final?.text).toBe(line + "\n\n还可调整。");
});

it("offers retry only on a finished reply and never for a denied data reference", () => {
  const turn = beginReply(undefined, () => true);
  const denied = fence.replace('title="产能"', 'data="result"');
  for (const answer of [denied, denied.slice(0, -5)]) {
    const block = turn.project("answer", answer, true, false)?.blocks?.[0];
    expect(block).toMatchObject({kind:"interactive", issue:"该回答无权访问指定数据"});
    expect(block).not.toHaveProperty("retry");
  }
  const broken = fence.slice(0, -5);
  expect(turn.project("answer", broken, false, false)?.blocks?.[0]).not.toHaveProperty("retry");
  expect(turn.project("answer", broken, true, false)?.blocks?.[0]).toMatchObject({retry:{}});
});

it("keeps normal replies, examples and separate items independent", () => {
  const turn = beginReply(undefined, () => true);
  expect(turn.project("1", "正常回答", true, false)).toBeUndefined();
  turn.project("1", raw.slice(0,-15), false, false);
  const source = "````md\n" + raw + "\n````";
  expect(turn.project("2", source, true, false)).toEqual({text:source});
  expect(turn.project("1", raw.slice(0,-15), true, true)).toEqual({text:"按当前效率能装配 170 台。"});
});

it("applies withdrawal and existing tool precedence at finalization", () => {
  let enabled = true;
  const turn = beginReply(undefined, () => enabled);
  expect(turn.project("1", raw, true, true)?.blocks).toBeUndefined();
  turn.project("2", raw, false, false);
  enabled = false;
  expect(turn.project("2", raw, true, false)).toEqual({text:"按当前效率能装配 170 台。\n\n还可调整。"});
});

it("restricts data references to the selected result in this turn", () => {
  const binding = {ref:"result", revision:"v1", sourceMessageId:"m1"};
  const turn = beginReply({binding, prompt:"用数据表", summary:"原始结果共 2 行。"}, () => true);
  const onlyCard = fence.replace("aibot-ui", 'aibot-ui data="result"');
  expect(turn.project("1", onlyCard, true, false)?.text).toBe("原始结果共 2 行。");
  expect(turn.project("1", onlyCard, true, true)?.text).not.toBe("原始结果共 2 行。");
  const answer = (ref: string) => turn.project("1", raw.replace("aibot-ui", 'aibot-ui data="' + ref + '"'), true, false);
  expect(answer("result")?.blocks?.[1]).toMatchObject({program:{binding}});
  expect(answer("another")?.blocks?.[1]).not.toHaveProperty("program");
});
