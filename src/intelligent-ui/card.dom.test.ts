// @vitest-environment happy-dom
import { createElement as h } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { compile } from "../../server/intelligent-ui/compile.ts";
import { api } from "../state/api";
import { Card } from "./card.tsx";
import guest from "./guest.txt?raw";
import { evaluate, type Task } from "./runtime.ts";

vi.mock("../state/api", () => ({api:vi.fn()}));

it("formats explicit decimal metrics and columns across pages without changing the query or IDs", async () => {
  const binding = {ref:"result", revision:"v1", sourceMessageId:"msg-1"};
  const columns = ["id","amount","unformatted"];
  const grant = {...binding, url:"/fixture", json:JSON.stringify({columns, total:6, rows:[]})};
  const program = compile('function Orders(){return <Box>' +
    '<Metric label="均额" datasetRef="result" aggregate={{op:"avg",column:"amount"}} filters={[]} decimals={2} unit="元"/>' +
    '<Metric label="本地" value={59.64} decimals={2}/><Metric label="整数" value={81} decimals={2}/>' +
    '<Metric label="默认" value={81}/><Table datasetRef="result" filters={[]} pageSize={3} decimals={{amount:2}}/></Box>}', binding);
  const row = (amount: string | number | null) => ({id:"001", amount, unformatted:10001});
  vi.mocked(api).mockResolvedValueOnce({columns, total:6, value:66.76, rows:[]})
    .mockResolvedValueOnce({columns, total:6, rows:[row(81),row(-1.235),row(0)]})
    .mockResolvedValueOnce({columns, total:6, rows:[row(null),row(""),row("9007199254740993.1")]});
  vi.stubGlobal("Worker", class {
    onmessage?: (event: {data:{output:unknown}}) => void;
    async postMessage(task: Task) { this.onmessage?.({data:{output:await evaluate(guest,task)}}); }
  });
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  const contents = (selector: string) => Array.from(host.querySelectorAll(selector), n => n.textContent);
  try {
    flushSync(() => root.render(h(Card, {program, grant, title:"订单"})));
    await vi.waitFor(() => expect(contents(".metric b")).toEqual(["66.76元","59.64","81.00","81"]));
    expect(contents("tbody td")).toEqual(["001","81.00","10001","001","-1.24","10001","001","0.00","10001"]);
    flushSync(() => host.querySelector<HTMLButtonElement>(".pagination button:last-child")!.click());
    await vi.waitFor(() => expect(contents("tbody td:nth-child(2)")).toEqual(["—","","9,007,199,254,740,993.10"]));
    const toggle = host.querySelector<HTMLButtonElement>(".card-actions button:last-child")!;
    toggle.focus();
    flushSync(() => toggle.click());
    expect(host.querySelector('[role="dialog"] table')).toBeTruthy();
    expect(contents("tbody td:nth-child(2)")).toEqual(["—","","9,007,199,254,740,993.10"]);
    flushSync(() => toggle.dispatchEvent(new KeyboardEvent("keydown", {key:"Escape",bubbles:true,cancelable:true})));
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(toggle);
    expect(contents("tbody td:nth-child(2)")).toEqual(["—","","9,007,199,254,740,993.10"]);
    expect(vi.mocked(api).mock.calls.map(([, init]) => JSON.parse(String(init!.body)))).toEqual([
      {filters:[],aggregate:{op:"avg",column:"amount"},offset:0,limit:1},
      {filters:[],offset:0,limit:3}, {filters:[],offset:3,limit:3},
    ]);
  } finally {
    flushSync(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});
