import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { parseWidgetInput } from "../../shared/widget.ts";
import { readOnlyChart } from "./legacy-chart";
import InlinePlot from "./InlinePlot";

function card(type = "bar") {
  const parsed = parseWidgetInput({type:"Card", title:"出货量", caption:"按日", children:[
    {type:"Chart", xAxis:"日期", data:[{日期:"周一",数量:3},{日期:"周二",数量:5}], series:[{type,dataKey:"数量"}]},
  ]});
  if (!parsed.ok) throw Error(parsed.error);
  return parsed.value;
}

it.each(["bar","line"])("projects a standalone %s without rewriting its history", type => {
  const root = card(type);
  const before = JSON.stringify(root);
  const plot = readOnlyChart(root)!;
  expect(plot.chart).toEqual({type, xKey:"日期", yKey:"数量", data:[{日期:"周一",数量:3},{日期:"周二",数量:5}]});
  const html = renderToStaticMarkup(createElement(InlinePlot, plot));
  for (const label of ["出货量","按日","周一","周二"]) expect(html).toContain(label);
  expect(html).not.toContain("<button");
  expect(JSON.stringify(root)).toBe(before);
});

it("keeps forms, actions, optional chart settings and non-equivalent data on the widget path", () => {
  const root = card();
  const chart = root.children![0]!;
  const series = {type:"bar",dataKey:"数量"};
  expect(readOnlyChart(card("area"))).toBeUndefined();
  for (const change of [{confirm:{label:"提交"}},{cancel:{}},{status:"pending"},{meta:"备注"},
    {children:[chart,{type:"Input",id:"n3",name:"data"}]},{type:"ListView"}]) {
    expect(readOnlyChart({...root,...change})).toBeUndefined();
  }
  for (const change of [{series:[series,series]}, {series:[{...series,stack:"a"}]}, {series:[{...series,label:"件数"}]},
    {data:[{日期:"周一",数量:null}]}, {data:[{日期:"周一",数量:Infinity}]}, {data:[]},
    {data:Array(501).fill({日期:"周一",数量:1})}, {showGrid:true}, {showLegend:false}, {height:200}]) {
    expect(readOnlyChart({...root,children:[{...chart,...change}]})).toBeUndefined();
  }
});
