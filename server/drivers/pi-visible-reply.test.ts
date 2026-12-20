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
