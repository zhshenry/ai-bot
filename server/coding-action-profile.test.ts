import { describe, expect, it } from "vitest";
import { NATIVE_APPS } from "../shared/native-cli.ts";
import { codingActionProfile, sessionRequired, sourceHelp } from "./coding-action-profile.ts";
import { cliControlActions } from "./native-cli-control.ts";

const services = ["workbuddy-desktop", "codeai-desktop", "officeace-desktop", "qoder-cn-desktop", "trae-cn-desktop"];
const programs = NATIVE_APPS.map(app => app.instanceId).filter(id => id !== "cursor");
const all = [...programs, ...services];
const options = { control: true, watch: true, jobSources: programs };

describe("connected coding sources", () => {
  it.each(all)("offers exact actions for %s", id => {
    const profile = codingActionProfile(id, undefined, options);
    expect(sessionRequired(id)).toBe(services.includes(id));
    expect(profile.controls).toEqual(Object.hasOwn(cliControlActions, id) ? cliControlActions[id as keyof typeof cliControlActions] : []);
    for (const action of ["overview", "track", "jobs", "job_append"]) expect(profile.actions.includes(action)).toBe(programs.includes(id));
    expect(profile.actions.includes("models")).toBe(["codeai-desktop", "codex-desktop", "codex"].includes(id));
    expect(profile.actions).toEqual(expect.arrayContaining(["list", "read", "bindings", "unbind", "bind"]));
  });

  it("keeps the legacy Cursor identity and excludes unavailable targets", () => {
    expect(codingActionProfile("cursor", undefined, options).controls).toEqual(cliControlActions.cursor);
    const desktop = codingActionProfile("codex-desktop", undefined, options);
    expect(desktop.actions).not.toContain("steer");
    expect(desktop.actions).not.toContain("active_list");
    const limited = codingActionProfile("claude", undefined, { control: false, watch: false, jobSources: [] });
    expect(limited.actions).toEqual(["list", "read", "bind", "unbind", "bindings", "overview"]);
  });

  it("keeps denied controls out of mixed-source guidance", () => {
    const profiles = all.map(id => codingActionProfile(id, { deny: ["native:coding_session_control"] }, { ...options, jobSources: [] }));
    const help = sourceHelp(profiles);
    expect(help).toContain("status");
    expect(help).not.toMatch(/steer|interrupt|cloud_send|rename|job_append|delete/);
    expect(codingActionProfile("codex", { deny: ["native:codex_threads"] }, options).actions).toEqual([]);
  });
});
