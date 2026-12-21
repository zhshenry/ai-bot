import type { StepContext } from "../browser-steps.ts";

export interface FormTurn extends StepContext {
  requestHelp?(instruction: string): Promise<{messageId:string} | {error:string}>;
  waiting?(id:string): boolean;
}

interface Failure {
  generation: string;
  intents: Set<string>;
  paused: boolean;
  card?: string;
  uncertain?: {recordId?:string};
}

const read = /^agent_browser_(?:snapshot|status|screenshot|get_url|get_text|read|wait|wait_for_selector|wait_for_text)$/;

function stopped(reason:string, result?:unknown) {
  const prior = result as {content?:{text?:string}[];structuredContent?:object} | undefined;
  return { isError:true, structuredContent:{source:"ai_bot",code:"waiting_for_person",executed:false,...prior?.structuredContent,paused:true,retryable:false},
    content:[{type:"text",text:[prior?.content?.[0]?.text, "AI Bot 已暂停浏览器操作。"+reason+" 请报告阻塞原因，停止重试。"].filter(Boolean).join("\n")}] };
}

export class FormRecovery {
  readonly #failures = new Map<string,Failure>();

  async run(session:string, turn:FormTurn, name:string, args:unknown, call:()=>Promise<unknown>) {
    const key = JSON.stringify([session,turn.threadId]);
    const prior = this.#failures.get(key);
    const input = args as {inspect?:{recordId?:string};field?:{label?:string};checkpoint?:{action?:string;recordId?:string}} | undefined;
    if (prior?.paused) {
      const waiting = prior.generation === turn.generation || prior.card && turn.waiting?.(prior.card);
      if (!read.test(name) && prior.uncertain) return stopped("上次提交结果未知，请按单号核对原记录，不要再次提交。");
      if (!read.test(name)) return stopped(waiting ? "请等待用户处理。" : "交还后请先重新读取页面快照。");
      const answer = await call();
      const checked = !prior.uncertain || input?.inspect?.recordId &&
        (!prior.uncertain.recordId || input.inspect.recordId === prior.uncertain.recordId);
      if (!waiting && checked && name === "agent_browser_snapshot" && !(answer as {isError?:boolean})?.isError) this.#failures.delete(key);
      return answer;
    }
    const result = await call();
    if (read.test(name)) return result;
    const answer = result as {isError?:boolean;structuredContent?:{source?:string;code?:string}} | undefined;
    const failure = answer?.structuredContent;
    const intent = input?.checkpoint ? JSON.stringify([input.checkpoint.action,input.checkpoint.recordId])
      : input?.field ? "field:"+input.field.label : "navigation";
    if (failure?.source !== "ai_bot") {
      if (prior && !answer?.isError && /_(click|fill|type|check|uncheck|select|upload)$/.test(name)) prior.intents.delete(intent);
      return result;
    }
    if (failure.code === "busy") return result;
    const uncertain = failure.code === "write_unknown";
    const state: Failure = prior?.generation === turn.generation ? prior
      : {generation:turn.generation,intents:new Set(),paused:false};
    if (state.paused) return stopped("请等待用户处理。",result);
    state.paused = uncertain || state.intents.has(intent);
    state.intents.add(intent);
    if (this.#failures.size >= 512 && !prior) this.#failures.delete(this.#failures.keys().next().value!);
    this.#failures.set(key,state);
    if (!state.paused) return result;
    if (uncertain) {
      state.uncertain = {recordId:input?.checkpoint?.recordId};
      return stopped("操作结果未知，只能回查记录，不能再次提交。",result);
    }
    const card = await turn.requestHelp?.("连续两次未通过安全检查。请接管浏览器，核对并打开目标页面，完成后交还控制权。请勿重复提交。");
    if (card && "messageId" in card) state.card = card.messageId;
    return stopped(state.card ? "已邀请用户接管，请等待用户处理。" : "请用户接管浏览器并核对页面。",result);
  }
}
