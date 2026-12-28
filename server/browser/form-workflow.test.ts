import { Window } from "happy-dom";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FormWorkflow, formTools, uncheckedFormAction } from "./form-workflow.ts";
import { TOOL_LIST } from "./tools.ts";

const fields = ["标题","描述","附件","提出人","责任人","严重程度"].map((label,i)=>({
  label, expected:["测试内容","复现步骤","","甲","乙","严重"][i],
}));
const checkpoint = { action:"create",scope:"#bug",button:"保存",fields };
const snapshot = "agent_browser_snapshot", click = "agent_browser_click";
const fixture = (chrome = true, afterRead?: (document: Window["document"])=>void, dataDir?: string, session = "session", personalCurrent?: () => boolean) => {
  const win = new Window({url:"https://cloudreq.example.invalid/newbug"});
  const document = win.document;
  document.body.innerHTML = `
    <div data-record-id="DTS-9">旧单</div>
    <section id="list"><label for="filter">状态</label><input id="filter" value="分析">
    <table><thead><tr><th>编号</th><th>标题</th><th>责任人</th><th>状态</th></tr></thead>
    <tbody>${["旧","甲","乙"].map((owner,i)=>"<tr><td>DTS-"+(9+i)+"</td><td>旧单"+i+"</td><td>"+owner+"</td><td>新建</td></tr>").join("")}</tbody></table>
    <nav>共 3 条 每页 20 条</nav></section>
    <form id="bug">${fields.map(({label,expected},i)=>'<label for="f'+i+'">'+label+'</label><input id="f'+i+'" value="'+expected+'">').join("")}
    <button id="save">保存</button></form>`;
  const forms = new FormWorkflow(undefined, dataDir, personalCurrent);
  const send = vi.fn(async (_request:unknown) => ({ content:[{type:"text",text:"Clicked"}] }));
  const rpc = async (request:unknown) => {
    const {name,arguments:args} = request as {name:string;arguments:Record<string,string>};
    if (name === "agent_browser_open") return {content:[{text:win.location.href}]};
    if (name === "agent_browser_eval") {
      expect(uncheckedFormAction(request,name,win.location.href)).toBe(false);
      const body = JSON.stringify(win.eval(chrome ? args.expression : args.script));
      afterRead?.(document);
      return {content:[{text:chrome ? body : JSON.stringify(body)}]};
    }
    if (uncheckedFormAction(request,name,win.location.href)) throw new Error("unchecked action");
    expect(args).not.toHaveProperty("checkpoint");
    return send(request);
  };
  const call = (name:string,args:object = {}) => forms.call(session,chrome,{name,arguments:args},rpc);
  const read = async (inspect:object) => {
    const r = await call(snapshot,{inspect}) as { content:{text:string}[];isError?:boolean };
    if (r.isError) throw new Error(r.content[0].text);
    return JSON.parse(r.content[0].text);
  };
  after.push(()=>win.close());
  return { document, call, read, send, forms };
};
const after: (()=>void)[] = [];
afterEach(()=>{ for (const close of after.splice(0)) close(); });

describe("record workflow",()=>{
  it.each([true,false])("binds a list entry to its only interactive button, including nested icons (%s)",async chrome=>{
    const {document,call,send}=fixture(chrome);
    document.body.innerHTML = '<table></table><div hidden><button class="entry">新建缺陷</button></div><button type="button" class="entry"><span>新建缺陷</span></button>';
    await call("agent_browser_open");
    for (const selector of [".entry",".entry span"]) {
      expect(await call(click,{selector})).not.toHaveProperty("isError");
      const actual = (send.mock.calls.at(-1)![0] as {arguments:{selector:string}}).arguments.selector;
      expect(document.querySelectorAll(actual)).toHaveLength(1);
      expect(document.querySelector(actual)).toBe(document.body.lastElementChild);
    }
  });
  it("distinguishes missing, ambiguous, disabled, submit and unverified actions",async()=>{
    const {document,call,send}=fixture();
    await call("agent_browser_open");
    document.body.innerHTML='<button disabled id="off">新建缺陷</button><button type="button">新建缺陷</button><button type="button">新建缺陷</button><form><button id="save">新建缺陷</button></form><button id="other" type="button">执行</button>';
    for(const [selector,code] of [["#gone","target_missing"],["#off","target_disabled"],["button","target_not_unique"],["#save","checkpoint_required"],["#other","checkpoint_required"]]) {
      const answer=await call(click,{selector});
      expect(answer).toMatchObject({isError:true,structuredContent:{source:"ai_bot",executed:false,code}});
      expect(JSON.stringify(answer)).toContain("AI Bot");
    }
    expect(send).not.toHaveBeenCalled();
  });
  it("stops before dispatch when a navigation target changes or belongs to a record",async()=>{
    const {call,send,document}=fixture(true,doc=>{doc.querySelector("#enter")!.textContent="删除";});
    document.body.innerHTML='<table></table><button id="enter" type="button">新建缺陷</button><div data-record-id="D-1"><button id="row" type="button">新建缺陷</button></div>';
    await call("agent_browser_open");
    expect(await call(click,{selector:"#enter"})).toMatchObject({structuredContent:{code:"target_changed"}});
    expect(await call(click,{selector:"#row"})).toMatchObject({structuredContent:{code:"checkpoint_required"}});
    expect(send).not.toHaveBeenCalled();
  });
  it("adds scoped inputs without changing native schemas",()=>{
    const tools = (formTools({tools:TOOL_LIST}) as {tools:typeof TOOL_LIST}).tools;
    expect(tools.find(t=>t.name===snapshot)?.inputSchema.properties).toHaveProperty("inspect");
    expect(tools.find(t=>t.name===click)?.inputSchema.properties).toHaveProperty("checkpoint");
    expect(TOOL_LIST.find(t=>t.name===click)?.inputSchema.properties).not.toHaveProperty("checkpoint");
  });
  it.each([true,false])("keeps pager, filters and rows separate (Chrome %s)",async chrome=>{
    const {read,document,call}=fixture(chrome);
    const query = {table:true,scope:"#list",labels:["状态"]};
    expect(await read(query)).toMatchObject({visibleRows:3,total:3,pageSize:20,filters:[{label:"状态",value:"分析"}]});
    document.querySelector("nav")!.textContent="每页20条";
    expect(await read({...query,recordId:"DTS-11"})).toMatchObject({total:null,partial:true,rows:[["DTS-11","旧单2","乙","新建"]]});
    expect(await call(snapshot,{inspect:{...query,recordId:"DTS-1"}})).toMatchObject({isError:true});
    expect(await call(snapshot,{inspect:{scope:"#bug",recordId:"DTS-9",labels:["责任人"]}})).toMatchObject({isError:true});
  });
  it("refuses wrong, read-only and ambiguous controls",async()=>{
    const {call,send,document}=fixture();
    const fill = (selector:string)=>call("agent_browser_fill",{selector,text:"乙",field:{scope:"#bug",label:"责任人"}});
    expect(await fill("#f3")).toMatchObject({isError:true});
    expect(await fill("#f4")).not.toHaveProperty("isError");
    expect(send.mock.calls[0]![0]).toMatchObject({arguments:{selector:"#f4"}});
    document.querySelector("#f4")!.setAttribute("readonly","");
    expect(await fill("#f4")).toMatchObject({isError:true});
    document.querySelector("#bug")!.insertAdjacentHTML("beforeend",'<input aria-label="责任人">');
    expect(await fill("#f4")).toMatchObject({isError:true});
    expect(send).toHaveBeenCalledTimes(1);
  });
  it("does not allow bypass via ordinary click, script, keyboard, refresh or a missing field",async()=>{
    const {call,send,document}=fixture();
    await call("agent_browser_open");
    for (const name of [click,"agent_browser_eval","agent_browser_press","agent_browser_navigate","agent_browser_fill","agent_browser_dialog_accept"]) {
      expect(await call(name,{selector:"#save",key:"Enter",action:name==="agent_browser_navigate"?"reload":undefined})).toMatchObject({isError:true});
    }
    expect(await call(click,{selector:"#save",checkpoint:{...checkpoint,fields:fields.slice(1)}})).toMatchObject({isError:true});
    document.querySelector("form")!.setAttribute("data-record-id","DTS-11");
    document.querySelector("button")!.textContent = "提交到分析";
    document.querySelector("input#f3")!.setAttribute("value","乙");
    expect(await call(click,{selector:"#save",checkpoint:{...checkpoint,action:"transition",button:"提交到分析",recordId:"DTS-11"}})).toMatchObject({isError:true});
    expect(send).not.toHaveBeenCalled();
  });
  it.each([true,false])("holds concurrent and repeated submissions after dispatch, even on timeout (%s)",async timeout=>{
    const {call,send,read}=fixture();
    await read({table:true,scope:"#list"});
    if (timeout) send.mockRejectedValueOnce(new Error("timeout"));
    const save = ()=>call(click,{selector:"#save",checkpoint});
    const results = await Promise.allSettled([save(),save()]);
    if (timeout) {
      expect(JSON.stringify(results[0])).toContain("结果未知");
      expect(results[0]).toMatchObject({value:{structuredContent:{code:"write_unknown",executed:null}}});
    }
    else expect(JSON.stringify(results[0])).toContain("待核实");
    expect(JSON.stringify(results[1])).toContain("isError");
    expect(await save()).toMatchObject({isError:true});
    expect(send).toHaveBeenCalledTimes(1);
  });
  it("holds a lost receipt across agents, driver changes and restarts until the original profile verifies the record", async () => {
    const dir = mkdtempSync(join(tmpdir(), "form-restart-"));
    after.push(() => rmSync(dir, { recursive: true, force: true }));
    const first = fixture(true, undefined, dir);
    const second = fixture(false, undefined, dir, "other");
    const list = { table: true, scope: "#list" };
    await Promise.all([first.read(list), second.read(list)]);
    first.send.mockRejectedValueOnce(new Error("response lost"));
    const save = (f: typeof first) => f.call(click, {selector:"#save",checkpoint});
    await Promise.all([save(first), save(second)]);
    expect(first.send.mock.calls.length + second.send.mock.calls.length).toBe(1);
    const files = join(dir, "browser", "pending-writes");
    expect(readdirSync(files)).toHaveLength(1);
    expect(readFileSync(join(files, readdirSync(files)[0]), "utf8")).not.toContain("测试内容");
    const restart = fixture(false, undefined, dir);
    await restart.read(list);
    expect(await save(restart)).toMatchObject({ isError: true });
    expect(restart.send).not.toHaveBeenCalled();
    for (const f of [second, restart]) {
      f.document.querySelector("tbody tr:last-child td:nth-child(2)")!.textContent = "测试内容";
      await f.read({ ...list, recordId: "DTS-11" });
      expect(readdirSync(files)).toHaveLength(f === second ? 1 : 0);
    }
  });
  it.each(["update","transition"])("locks a lost %s across restarts until verified by the original session", async action => {
    const dir = mkdtempSync(join(tmpdir(), "form-change-"));
    after.push(() => rmSync(dir, { recursive: true, force: true }));
    const open = (session: string) => {
      const f = fixture(true, undefined, dir, session);
      f.document.querySelector("form")!.setAttribute("data-record-id","DTS-11");
      f.document.querySelector("tbody tr:last-child td:nth-child(2)")!.textContent = "测试内容";
      return f;
    };
    const first = open("a");
    const status = { table:true,scope:"#list",recordId:"DTS-11" };
    await first.read(status);
    if (action === "transition") {
      expect(await first.call(click,{selector:"#save",checkpoint:{...checkpoint,action,recordId:"DTS-11",expectedStatus:"新建"}}))
        .toMatchObject({structuredContent:{code:"status_required"}});
      expect(first.send).not.toHaveBeenCalled();
    }
    const save = (f: typeof first) => f.call(click,{selector:"#save",checkpoint:{...checkpoint,action,recordId:"DTS-11",expectedStatus:"分析"}});
    first.send.mockRejectedValueOnce(new Error("lost"));
    expect(await save(first)).toMatchObject({structuredContent:{code:"write_unknown"}});
    for (const session of ["b","a"]) {
      const f = open(session);
      await f.read(status);
      expect(f.forms.hasPendingWork()).toBe(true);
      expect(await save(f)).toMatchObject({structuredContent:{code:"already_attempted"}});
      expect(f.send).not.toHaveBeenCalled();
      const inspect = action === "transition" ? {table:true,scope:"#list",recordId:"DTS-11"} :
        {scope:"#bug",recordId:"DTS-11",labels:fields.map(f => f.label).reverse()};
      await f.read(inspect);
      expect(f.forms.hasPendingWork()).toBe(true);
      f.document.querySelector("tbody tr:last-child td:last-child")!.textContent = "分析";
      if (action === "update") {
        for (const field of f.document.querySelectorAll("form input")) field.setAttribute("disabled","");
        await f.read(inspect);
        expect(f.forms.hasPendingWork()).toBe(true);
        f.document.querySelector("form")!.outerHTML = '<section id="bug" data-record-id="DTS-11">' +
          fields.map(f => '<span data-field-label="' + f.label + '">' + f.expected + '</span>').join("") + '</section>';
      }
      await f.read(inspect);
      expect(f.forms.hasPendingWork()).toBe(session !== "a");
    }
  });
  it.each(["create", "update", "transition"])("retains a detached Chrome %s receipt without blocking unrelated engine changes", async action => {
    const dir = mkdtempSync(join(tmpdir(), "personal-write-"));
    after.push(() => rmSync(dir, { recursive: true, force: true }));
    const list = { table:true, scope:"#list" };
    const record = action === "create" ? {} : { recordId: "DTS-11" };
    const save = async (f: ReturnType<typeof fixture>) => {
      if (action !== "create") f.document.querySelector("form")!.setAttribute("data-record-id", "DTS-11");
      await f.read({ ...list, ...record });
      return f.call(click, { selector:"#save", checkpoint:{ ...checkpoint, action, ...record, expectedStatus:"分析" } });
    };
    const first = fixture(false, undefined, dir, "personal-guest-first", () => true);
    first.send.mockRejectedValueOnce(new Error("response lost"));
    expect(await save(first)).toMatchObject({ structuredContent: { code:"write_unknown" } });
    expect(first.forms.hasPendingWork()).toBe(true);
    const other = fixture(false, undefined, dir, "personal-guest-other", () => true);
    expect(await save(other)).toMatchObject({ structuredContent: { code:"already_attempted" } });
    expect(other.send).not.toHaveBeenCalled();
    const builtIn = fixture(true, undefined, dir);
    expect(builtIn.forms.hasPendingWork(true)).toBe(false);
    expect(builtIn.forms.hasPendingWork()).toBe(true);
    expect(await save(builtIn)).toMatchObject({ structuredContent: { code:"already_attempted" } });
    expect(builtIn.send).not.toHaveBeenCalled();
    const files = join(dir, "browser", "pending-writes");
    const file = join(files, readdirSync(files)[0]);
    expect(readFileSync(file, "utf8")).not.toMatch(/测试内容|personal-guest|cloudreq/);
    writeFileSync(file, '{"temporaryChrome":true}');
    expect(builtIn.forms.hasPendingWork(true)).toBe(true);
  });
  it("does not reserve or send a Chrome write if the lease expires during the last observation", async () => {
    const dir = mkdtempSync(join(tmpdir(), "personal-expiry-"));
    after.push(() => rmSync(dir, { recursive: true, force: true }));
    let observations = 0;
    const f = fixture(false, () => { observations++; }, dir, "personal-guest-first", () => observations < 3);
    await f.read({ table:true, scope:"#list" });
    expect(await f.call(click, { selector:"#save", checkpoint })).toMatchObject({ structuredContent: { code:"session_changed" } });
    expect(f.send).not.toHaveBeenCalled();
    expect(f.forms.hasPendingWork()).toBe(false);
  });
  it("does not send if durable registration fails", async () => {
    const dir = mkdtempSync(join(tmpdir(), "form-no-store-"));
    after.push(() => rmSync(dir, { recursive: true, force: true }));
    writeFileSync(join(dir, "browser"), "occupied");
    const f = fixture(true, undefined, dir);
    await f.read({table:true,scope:"#list"});
    expect(await f.call(click, {selector:"#save",checkpoint})).toMatchObject({ isError: true });
    expect(f.send).not.toHaveBeenCalled();
  });
  it("requires a prior scoped list, rejects an existing title and holds transition until the same row is verified",async()=>{
    const {call,send,read,document}=fixture();
    const save = ()=>call(click,{selector:"#save",checkpoint});
    const list = {table:true,scope:"#list"};
    expect(await save()).toMatchObject({isError:true});
    await read({...list,labels:["状态"]});
    expect(JSON.stringify(await save())).toContain("筛选条件");
    document.querySelector("#filter")!.setAttribute("value","");
    const title = document.querySelector("tbody tr:last-child td:nth-child(2)")!;
    title.textContent = "测试内容";
    await read(list);
    expect(JSON.stringify(await save())).toContain("已有同标题");
    expect(send).not.toHaveBeenCalled();
    title.textContent = "旧单";
    await read(list);
    expect(await save()).not.toHaveProperty("isError");
    expect(send.mock.calls[0]![0]).toMatchObject({arguments:{selector:"#save"}});
    document.querySelector("form")!.setAttribute("data-record-id","DTS-11");
    document.querySelector("button")!.textContent = "提交到分析";
    const transition = ()=>call(click,{selector:"#save",checkpoint:{...checkpoint,action:"transition",button:"提交到分析",recordId:"DTS-11"}});
    expect((await read({...list,recordId:"DTS-9"})).verification).toContain("未能核实");
    expect(await transition()).toMatchObject({isError:true});
    title.textContent = "测试内容";
    expect((await read({...list,recordId:"DTS-11"})).verification).toContain("同一行");
    expect(await transition()).not.toHaveProperty("isError");
    expect(send).toHaveBeenCalledTimes(2);
  });
  it("rejects direct raw calls on a live ticket URL regardless of forged inputs",()=>{
    expect(uncheckedFormAction({arguments:{checkpoint}},click,"https://example.invalid/newbug")).toBe(true);
    expect(uncheckedFormAction({arguments:{}},"agent_browser_dialog_accept","https://example.invalid/newbug")).toBe(true);
    expect(uncheckedFormAction({arguments:{}},click,"https://example.invalid/home")).toBe(false);
  });
});
