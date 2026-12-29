import { DESKTOP_APPS } from "../shared/desktop-apps.ts";
import { nativeApp } from "../shared/native-cli.ts";
import { cliControlActions, permitsCliSessionAction, permitsCliSessionRead, permitsManagedJob } from "./native-cli-control.ts";

export function requestsCodexResume(text: string, threadId: string) {
  const request = text.replace(/(?:不要|别|无需)新[建开](?:一[个条])?(?:会话|对话|聊天|线程)|\b(?:do not|don't|don’t) (?:start|open|create) (?:a )?new (?:chat|thread|session|conversation)\b/giu, "");
  if (/(?:新建|新开|另开|独立|全新|新的)(?:一[个条])?的?(?:会话|对话|聊天|线程)|(?:不要|别|不再)(?:复用|继续|续聊|用(?:上次|之前|刚才|原|旧|这|那|已有))|\b(?:new|fresh|separate) (?:chat|thread|session|conversation)\b/iu.test(request)) return false;
  const targets = new Set<string>();
  const references = [...request.matchAll(/codex:\/\/threads\/([\w-]+)|\b[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}\b/giu)];
  for (const match of references) {
    const id = match[1] ?? match[0];
    const clause = request.slice(0, match.index).split(/[，,。；;！？!?\n]/u).at(-1)!;
    if (/(?:不要|别|不再|勿|不用|排除|禁止|不发|不选|\b(?:not|don't|don’t|except|exclude|never)\b)/iu.test(clause)) {
      if (id === threadId) return false;
    } else {
      targets.add(id);
    }
  }
  if (references.length) return targets.size === 1 && targets.has(threadId);
  return request.includes(threadId) || /继续|续聊|接着|追加|(?:刚才|上次|之前|原来|已有|原|同一|这[个条]|那[个条])的?(?:那个|那条|任务|会话|对话|聊天|线程)|\b(?:continue|resume|follow[ -]?up|(?:previous|existing|same) (?:thread|chat|session|conversation|task))\b/iu.test(request);
}

export function sessionRequired(id: string) {
  return !nativeApp(id) && DESKTOP_APPS.some(app => app.id === id);
}

export const supportsModelChoice = (id: string) => id === "codex" || id === "codex-desktop" || id === "codeai-desktop";

export function codingActionProfile(id: string, scope: unknown, options: {
  control: boolean; watch: boolean; jobSources: readonly string[];
}) {
  const actions: string[] = [], controls: string[] = [];
  if (!permitsCliSessionRead(scope, id)) return { id, actions, controls };
  actions.push("list", "read", "bind", "unbind", "bindings");
  if (nativeApp(id)) {
    actions.push("overview");
    if (options.watch) actions.push("track", "untrack", "watch_new", "unwatch_new");
    if (options.jobSources.includes(id) && permitsManagedJob(scope, id)) actions.push("jobs", "job_stop", "job_append");
  }
  if (supportsModelChoice(id)) actions.push("models");
  if (options.control && Object.hasOwn(cliControlActions, id)) {
    for (const action of cliControlActions[id as keyof typeof cliControlActions]) {
      if (permitsCliSessionAction(scope, id, action)) controls.push(action);
    }
  }
  return { id, actions, controls };
}

export function sourceHelp(profiles: ReturnType<typeof codingActionProfile>[]) {
  const groups = new Map<string, string[]>();
  for (const { id, controls, actions } of profiles) {
    if (!actions.length) continue;
    const extras = [...actions.slice(5), ...controls].join("/") || "history only";
    const ids = groups.get(extras) ?? [];
    ids.push(id);
    groups.set(extras, ids);
  }
  return groups.size > 1 ? " Extras by source: " + Array.from(groups, ([extras, ids]) => ids.join(",") + "=" + extras).join(". ") + "." : "";
}
