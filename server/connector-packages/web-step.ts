import type { WebDeclaration, WebInput } from "./web.ts";

interface Step {
  web: WebDeclaration;
  account: string;
  action: WebInput["action"] | "review" | "recheck";
  values?: Record<string, string>;
  nonce: string;
}

// Only host code executes in the isolated world. The package and tool arguments are JSON data.
export function webStep(step: Step) {
  return String.raw`(async () => {
    const {web,account,action,values,nonce} = ` + JSON.stringify(step) + String.raw`;
    const takeover = {status:"takeover"};
    const unknown = {status:"unknown"};
    const one = id => {
      const matches = document.querySelectorAll(id);
      const el = matches[0];
      if (matches.length !== 1 || !(el instanceof HTMLElement) || el.closest('[hidden],[inert],[aria-hidden=true]')) return;
      if (!el.getClientRects().length || !el.checkVisibility({opacityProperty:true,visibilityProperty:true})) return;
      return el;
    };
    const text = el => el && !el.matches('input,textarea,select,[contenteditable]') &&
      !el.querySelector('input,textarea,select,[contenteditable]') ? el.innerText.trim() : "";
    const signedIn = () => location.href === web.url && text(one(web.account)) === account;
    if (!signedIn()) return takeover;
    if (action === "status") return {status:"ready"};
    if (action === "query") {
      const content = text(one(web.query));
      return content && content.length <= 8000 ? {status:"read",text:content} : takeover;
    }

    const button = one(web.submit);
    const name = text(button);
    const form = button?.form;
    const picker = web.network?.write?.attachment;
    const file = picker && one(picker.selector);
    if (picker && (!(file instanceof HTMLInputElement) || file.type !== "file" || file.multiple ||
      file.form !== form || file.files.length !== (action === "submit" ? 1 : 0))) return takeover;
    if (!(button instanceof HTMLButtonElement) || !name || name.length > 160 || button.type === "reset" ||
      button.matches(':disabled,[aria-disabled=true],[formaction],[formtarget]') ||
      form && (form.action !== web.url || form.target && form.target !== "_self")) return takeover;
    const controls = Object.entries(web.fields).map(([key,id]) => ({el:one(id),id,value:values[key]}));
    const safe = () => signedIn() && button === one(web.submit) && text(button) === name &&
      controls.every(({el,id}) => el && el === one(id) && el.form === form &&
        (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement && ["text","search"].includes(el.type) ||
          web.network && (el instanceof HTMLSelectElement && !el.multiple ||
          el instanceof HTMLInputElement && ["date","number","email","tel"].includes(el.type))) &&
        !el.readOnly && !el.matches(':disabled,[aria-disabled=true]') &&
        !/pass(word|code)|secret|token|one-time|otp|cc-number|cc-csc|验证码|密码/i.test([el.id,el.name,el.autocomplete,el.placeholder,el.ariaLabel].join(" ")));
    const matches = () => safe() && controls.every(({el,value}) => el.value === value);
    if (!safe() || form && Array.from(form.elements).some(el =>
      el !== button && el !== file && !el.disabled && !controls.some(control => control.el === el))) return takeover;
    const key = Symbol.for("ai-bot.web-submission");
    if (globalThis[key]?.sent) return unknown;
    if (action === "fill") {
      delete globalThis[key];
      for (const {el,value} of controls) {
        if (!safe()) return takeover;
        el.value = value;
        el.dispatchEvent(new Event("input",{bubbles:true}));
        if (!safe()) return takeover;
        el.dispatchEvent(new Event("change",{bubbles:true}));
      }
      return matches() ? {status:"filled"} : takeover;
    }
    if (!matches() || document.querySelectorAll(web.success).length > 1 || text(one(web.success))) return takeover;
    if (action === "review") {
      globalThis[key] = {nonce,button,name,form,file,type:button.type,fields:controls.map(c => c.el)};
      return {status:"ready",text:name};
    }
    const review = globalThis[key];
    if (review?.nonce !== nonce || review.name !== name || review.button !== button ||
      review.form !== form || review.file !== file || review.type !== button.type ||
      !controls.every(({el},i) => el === review.fields[i])) return takeover;
    if (action === "recheck") return {status:"ready",text:name};
    if (action !== "submit") return takeover;
    review.sent = true;
    button.click();
    for (let i = 0; i < 20; i++) {
      if (!signedIn()) return unknown;
      const receipt = text(one(web.success));
      if (receipt && receipt.length <= 512) return {status:"confirmed",text:receipt};
      await new Promise(resolve => setTimeout(resolve,100));
    }
    return unknown;
  })()`;
}
