import { DESKTOP_APPS } from "../shared/desktop-apps.ts";
import { nativeApp } from "../shared/native-cli.ts";
import { cliControlActions, permitsCliSessionAction, permitsCliSessionRead, permitsManagedJob } from "./native-cli-control.ts";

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
