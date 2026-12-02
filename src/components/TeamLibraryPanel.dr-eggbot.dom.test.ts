// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setLocale, t } from "@/lib/i18n";
import { setTeamPeople } from "@/state/team-people";
import { setTeamChats } from "@/state/team-chats";

const fixture = vi.hoisted(() => ({ api: vi.fn(), create: vi.fn(), dispatch: vi.fn(), close: vi.fn(), imported: vi.fn() }));
vi.mock("@/state/store", async original => ({
  ...await original<typeof import("@/state/store")>(), api: fixture.api,
  useStore: () => ({ state: { bots: [], config: null, botCreationPending: false }, dispatch: fixture.dispatch }),
}));
vi.mock("@/lib/create-configured-bot", async original => ({ ...await original<typeof import("@/lib/create-configured-bot")>(), createConfiguredBot: fixture.create }));
vi.mock("@/lib/thread-preferences", () => ({ useShowThreads: () => false }));
import { TeamLibraryPanel } from "./TeamLibraryPanel";

let host: HTMLDivElement, root: Root, returnButton: HTMLButtonElement;
const button = (text: string) => [...document.querySelectorAll<HTMLButtonElement>("button")].find(item => (item.getAttribute("aria-label") ?? item.textContent?.trim()) === text)!;
const openPreview = async () => {
  await act(async () => document.querySelector<HTMLButtonElement>('[data-bot-template="dr-eggbot"]')!.click());
};

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.clearAllMocks(); setLocale("en"); setTeamPeople(null); setTeamChats(null);
  fixture.api.mockImplementation(async (path: string) => {
    if (path === "/api/org-library") return { organization: null, packages: [] };
    if (path === "/api/bot-defaults") return { defaults: { profile: { approvalMode: "ask" }, memory: {}, skills: [], routines: [] }, modelSelection: { instanceId: "pi", model: "fixture" }, suggestedName: "Fixture" };
    throw new Error(path);
  });
  fixture.create.mockResolvedValue({ bot: { id: "created", name: "dr eggbot" }, warnings: [] });
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
  returnButton = document.createElement("button"); document.body.append(returnButton);
  await act(async () => root.render(createElement(TeamLibraryPanel, { onClose: fixture.close, onImported: fixture.imported, returnFocusRef: { current: returnButton } })));
});
afterEach(async () => {
  await act(async () => root.unmount()); host.remove(); returnButton.remove(); vi.unstubAllGlobals();
});

it("shows only the new Bot card and previews the actual four skills without creating anything", async () => {
  expect(document.querySelectorAll("[data-bot-template]")).toHaveLength(1);
  expect(document.body.textContent).not.toContain("No templates yet.");
  await openPreview();
  expect(document.querySelectorAll("[data-dr-eggbot-skill]")).toHaveLength(4);
  expect(document.querySelector('[data-dr-eggbot-preview]')!.textContent).toContain("不自动巡检");
  expect(fixture.create).not.toHaveBeenCalled();
  await act(async () => button(t("templates.back")).click());
  expect(document.querySelector('[data-bot-template="dr-eggbot"]')).not.toBeNull();
  expect(fixture.imported).not.toHaveBeenCalled();
});

it("submits once while creation is pending and gives the actual four-skill draft to the existing creator", async () => {
  let resolve: (value: unknown) => void = () => {};
  fixture.create.mockImplementation(() => new Promise(done => { resolve = done; }));
  await openPreview();
  await act(async () => {
    const create = document.querySelector<HTMLButtonElement>("[data-create-dr-eggbot]")!;
    create.click(); create.click();
  });
  expect(fixture.create).toHaveBeenCalledOnce();
  const draft = fixture.create.mock.calls[0]![0];
  expect(draft.bot).toMatchObject({ name: "dr eggbot", chiefOfStaff: false, modelSelection: { instanceId: "pi", model: "fixture" } });
  expect(draft.template.skills).toHaveLength(4);
  expect(draft.template.routines).toEqual([]);
  expect(fixture.imported).not.toHaveBeenCalled();
  await act(async () => resolve({ bot: { id: "created", name: "dr eggbot" }, warnings: [] }));
  expect(fixture.imported).toHaveBeenCalledExactlyOnceWith({ name: "dr eggbot", members: 1 });
  expect(fixture.dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: "botAdded", bot: { id: "created", name: "dr eggbot" } }));
});

it("keeps a failed preview open and permits one explicit retry", async () => {
  fixture.create.mockRejectedValueOnce(new Error("Fixture setup rejected"));
  await openPreview();
  await act(async () => document.querySelector<HTMLButtonElement>("[data-create-dr-eggbot]")!.click());
  expect(document.querySelector('[role="alert"]')!.textContent).toBe("Fixture setup rejected");
  expect(fixture.imported).not.toHaveBeenCalled();
  expect(document.querySelector('[data-dr-eggbot-preview]')).not.toBeNull();
  await act(async () => document.querySelector<HTMLButtonElement>("[data-create-dr-eggbot]")!.click());
  expect(fixture.create).toHaveBeenCalledTimes(2);
  expect(fixture.imported).toHaveBeenCalledOnce();
});
