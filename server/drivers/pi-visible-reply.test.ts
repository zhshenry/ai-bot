import { describe, expect, it } from "vitest";
import type { AssistantMessage } from "@earendil-works/pi-ai";
import { piVisibleReply } from "./pi-visible-reply.ts";
import { BrowserProgress } from "./browser-progress.ts";
import { piToolDecision } from "./pi-tool-policy.ts";
import { parseSkillManageReferences } from "../skill-request-card.ts";

function render(value:string, request = "继续核对") {
  const reply = piVisibleReply(request,true);
  const parts = [...value].map(s=>({type:"text",text:s}));
  const message = {content:[...parts,{type:"toolCall",name:"browser"}]} as AssistantMessage;
  const streamed = [...value].map(s=>reply.push(s)).join("");
  const end = reply.finish(message);
  return [streamed + end.delta,end.text,message.content.flatMap(c=>c.type==="text"?[c.text]:[]).join("")];
}

describe("browser work in Pi",()=>{
  it("collapses consecutive identical tool statuses and keeps the final answer", () => {
    const reply = piVisibleReply("检查群消息", true);
    for (const [tool, expected] of [[true, "无变化。"], [true, ""], [false, "无变化。"]] as const) {
      const message = {content:[{type:"text", text:"无变化。"}, ...(tool ? [{type:"toolCall"}] : [])]} as AssistantMessage;
      expect(reply.push("无变化。") + reply.finish(message).delta).toBe(expected);
    }
  });
  it.each(["Unchanged. Continue. 没动。继续。", "没动。继续。", "空群。继续。", "Continue: 123456789, 987654321",
    "All 20 checked. Now report.", "No updates. Moving on.", "Next conversation.", "Continue."])("holds split control notes until a tool is known: %s", note => {
    expect(render(note)).toEqual(["", "", ""]);
    expect(render(note, "逐字返回 " + note)).toEqual([note, note, note]);
    expect(render(note, "翻译上面那段英文")).toEqual([note, note, note]);
  });
  it("keeps substantive results, requests, ordinary answers and the tool call itself", () => {
    for (const text of ["No updates. Please confirm access.", "没动。继续检查需要你批准。", "Unchanged. Continue reading the next paragraph."]) {
      expect(render(text)).toEqual([text, text, text]);
    }
    const reply = piVisibleReply("查看最近的消息", true);
    const answer = "All 20 checked. Now report.\n有两条需要你确认。";
    const m = {content:[{type:"text",text:answer}], stopReason:"stop"} as AssistantMessage;
    expect(reply.push(answer) + reply.finish(m).delta).toBe("有两条需要你确认。");
    expect(m.content).toEqual([{type:"text",text:"有两条需要你确认。"}]);
    const plain = "No updates.";
    expect(reply.push(plain) + reply.finish({content:[{type:"text",text:plain}],stopReason:"stop"} as AssistantMessage).delta).toBe(plain);
  });
  it.each([
    "点击又被拦。之前这个按钮点击是成功的。可能因为隐藏 Tab 有多个同文本按钮。再试带 field 参数。也可以试 human: true。如果失败，试 snapshot inspect。",
    "The click was blocked again. Let me try the CSS selector. If that fails, try human: true.",
    "先试 ref，失败再试 human: true。"
  ])("removes a fragmented browser plan before a tool but keeps progress: %s",draft=>{
    const note = "刚才的点击被安全校验拦截，我正在核对页面定位方式。";
    expect(render(draft+"\n"+note)).toEqual([note,note,note]);
    expect(render(draft)).toEqual(["","",""]);
    expect(render(draft,"分析这段话 "+draft)).toEqual([draft,draft,draft]);
  });
  it("streams ordinary messages and keeps technical answers",()=>{
    const reply = piVisibleReply("解释参数",true);
    expect(reply.push("校验已完成")).toBe("校验已完成");
    const answer = "点击被拦时先试 ref，再试 CSS selector。";
    expect(render(answer,"请解释 CSS 和 ref 的区别")).toEqual([answer,answer,answer]);
    const final = piVisibleReply("继续",true);
    const message = {content:[{type:"text",text:answer}],stopReason:"stop"} as AssistantMessage;
    expect(final.push(answer) + final.finish(message).delta).toBe(answer);
    const long = "点击又被拦。再试 human: true。".repeat(120);
    expect(render(long)).toEqual(["","",""]);
    const note = "I’m checking the page.";
    expect(render("The click failed. Try ref. If that fails, try CSS. "+note)).toEqual([note,note,note]);
  });
  it.each(["用户问为什么停了。我需要继续……","执行 eval click 保存。","没有技能。创建一个。","SKILL.md 要包含……","用 document.querySelector('#id').click()。"])("removes a split leading draft %s",draft=>{
    const answer = "原单责任人只读，尚未重建。";
    expect(render(draft+"\n"+answer)).toEqual([answer,answer,answer]);
    expect(render(draft)).toEqual(["","",""]);
  });
  it.each(["用户问为什么停了。当前页面被锁定。","“执行 eval click 保存。”","SKILL.md 要包含示例。","执行 eval click 保存。"])("keeps explanations and quoted examples %s",answer=>{
    expect(render(answer,"解释这句话 "+answer)).toEqual([answer,answer,answer]);
  });
  it("limits repeated failure, resets on progress and holds writes for a status question",()=>{
    const calls = new BrowserProgress();
    const check = ()=>calls.check("agent_browser_click",{selector:"#go"},"处理问题");
    check().record?.({ok:false});
    check().record?.({ok:true});
    check().record?.({ok:false});
    expect(check().reason).toBeUndefined();
    check().record?.({ok:false});
    expect(check().reason).toContain("停止");
    expect(calls.check("agent_browser_click",{},"为什么停了？").reason).toContain("进展");
    expect(calls.check("agent_browser_batch",{},"为什么停了？").reason).toContain("进展");
    expect(calls.check("agent_browser_dialog_accept",{},"为什么停了？").reason).toContain("进展");
    expect(calls.check("agent_browser_dialog_dismiss",{},"为什么停了？").reason).toContain("进展");
    expect(calls.check("agent_browser_snapshot",{},"为什么停了？").reason).toBeUndefined();
  });
  it("requires confirmation under full access and only allows structured inspection on authorized reads",()=>{
    const view = {title:"browser",kind:"browser" as const,operation:"agent_browser_snapshot",input:{inspect:{scope:"#bug"}},ask:true};
    expect(piToolDecision("auto",view,true)).toBe("allow");
    expect(piToolDecision("auto",view,false)).not.toBe("allow");
    expect(piToolDecision("auto",{...view,operation:"agent_browser_batch"},true)).toBe("review");
    expect(piToolDecision("auto",{...view,operation:"agent_browser_dialog_accept"},true)).toBe("review");
    expect(piToolDecision("full",{...view,operation:"agent_browser_click",alwaysConfirm:true})).toBe("ask");
  });
  it("checks conversation skill references, leaving imports and generic examples alone",()=>{
    const references = [{path:"references/form.md",content:"el.innerHTML = body"}];
    expect(parseSkillManageReferences(references,"CloudReq")).toHaveProperty("error");
    expect(parseSkillManageReferences([],"CloudReq 责任人 w00012345")).toHaveProperty("error");
    expect(parseSkillManageReferences(references)).toEqual(references);
    expect(parseSkillManageReferences([],"CloudReq 按单号验证责任人")).toEqual([]);
  });
});
