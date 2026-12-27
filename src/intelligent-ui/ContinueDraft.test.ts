// @vitest-environment happy-dom
import { createElement as h } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDraft, getDraftChannelMode, restoreComposerDraft, useComposerDraft } from "@/lib/drafts";
import { t } from "@/lib/i18n";
import { ContinueDraft } from "./ContinueDraft";
import type { Control, Frame } from "./validate";

const threadId = "trial-a";
const draftId = "bot:atlas:" + threadId;
const view = (percent = 34): Frame => {
  const controls: Control[] = [
    { type:"Slider", path:"s", children:[], bound:true, p:{label:"效率",value:percent,unit:"%",min:0,max:60,step:1} },
    { type:"Select", path:"r", children:[], bound:true, p:{label:"地区",value:"hidden-code",
      options:[{value:"hidden-code",label:"华东"},{value:"other",label:"华南"}]} },
    { type:"Tabs", path:"t", children:[], bound:true, p:{value:"id",options:[{value:"id",label:"每月"}]} },
    { type:"Button", path:"b", children:["动作"], bound:true, p:{} },
  ];
  return {state:[percent,"hidden-code","secret"],tree:{type:"Box",path:"root",children:controls,bound:false,p:{}},
    controls:new Map(controls.map(control => [control.path, control]))};
};
function Composer({ readOnly, disabled }: {readOnly?: boolean; disabled?: boolean}) {
  const [value, set] = useComposerDraft(draftId);
  return h("textarea", {value, onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => set(e.target.value),
    "data-composer-thread": threadId, "data-composer-draft": draftId, readOnly, disabled});
}

describe("follow-up draft", () => {
  let host: HTMLElement, root: Root;
  const render = (frame: Frame, id = threadId, opts = {}) =>
    flushSync(() => root.render(h("main", {"data-look":"chat"},
      h(ContinueDraft, {view:frame, threadId:id}), h(Composer, opts))));
  const click = () => flushSync(() => host.querySelector("button")!.click());

  beforeEach(() => {
    restoreComposerDraft(draftId, {text:"保留原文", attachments:[], channelMode:"goal"});
    host = document.body.appendChild(document.createElement("div"));
    root = createRoot(host);
  });
  afterEach(() => {
    flushSync(() => root.unmount());
    host.remove();
  });

  it("adds only visible conditions once to the correct editable draft and never submits", async () => {
    const submit = vi.fn();
    host.addEventListener("submit", submit);
    render(view());
    const button = host.querySelector("button")!;
    const input = host.querySelector("textarea")!;
    expect(button.type).toBe("button");
    expect(button.textContent).toContain(t("intelligentUi.continueDraft"));
    flushSync(() => { button.click(); button.click(); });
    const expected = "保留原文\n\n" + t("intelligentUi.conditions", {values:"效率 34% · 地区 华东 · 每月"});
    expect(input.value).toBe(expected);
    expect(getDraft(localStorage, draftId)).toBe(expected);
    expect(getDraftChannelMode(localStorage, draftId)).toBe("goal");
    expect(input.value).not.toMatch(/hidden-code|secret|动作|华南/);
    await vi.waitFor(() => expect(document.activeElement).toBe(input));
    expect(input.selectionStart).toBe(expected.length);
    render(view(38));
    click();
    expect(input.value).toContain("38%");
    expect(submit).not.toHaveBeenCalled();
  });

  it("does nothing after a thread switch, in read-only or locked chat, or without a bound composer", () => {
    render(view(), "trial-b");
    click();
    render(view(), threadId, {readOnly:true});
    click();
    render(view(), threadId, {disabled:true});
    click();
    render(view());
    host.querySelector("textarea")!.removeAttribute("data-composer-thread");
    click();
    expect(getDraft(localStorage,draftId)).toBe("保留原文");
    expect(getDraft(localStorage,"bot:atlas:trial-b")).toBe("");
  });

  it("offers no follow-up for a static result or a button without visible parameters", () => {
    const frame = view();
    for (const path of ["s","r","t"]) frame.controls.delete(path);
    render(frame);
    expect(host.querySelector("button")).toBeNull();
    frame.controls.clear();
    render(frame);
    expect(host.querySelector("button")).toBeNull();
  });
});
