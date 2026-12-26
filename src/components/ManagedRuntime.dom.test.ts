// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { api } from "@/state/api";
import { ManagedRuntime } from "./ManagedRuntime";

vi.mock("@/state/api", () => ({ api: vi.fn() }));
const read = vi.mocked(api);
const refresh = vi.fn(async () => {});
const initial = { supported:true, external:false, busy:false, auto:false };
const preview = {token:"preview",version:"2.0.0",bytes:8 * 1024 * 1024,host:"github.com"};
let host: HTMLDivElement, root: Root;
const show = () => act(async () => {
  root.render(createElement(ManagedRuntime, {application:"codex", refresh}));
});
const click = (action: string) => act(async () => { host.querySelector<HTMLButtonElement>('[data-runtime-action="' + action + '"]')!.click(); });

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  read.mockReset();
  refresh.mockClear();
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });

it("respects an external CLI, does not check online until asked", async () => {
  read.mockResolvedValueOnce({...initial, external:true});
  await show();
  expect(host.querySelector("button")).toBeNull();
  expect(host.textContent).toContain("codex update");
  expect(read).toHaveBeenCalledTimes(1);
});

it("reviews version, size and host before download; supports cancel, retry and explicit removal", async () => {
  read.mockResolvedValueOnce(initial).mockResolvedValueOnce(preview).mockResolvedValueOnce(preview)
    .mockResolvedValueOnce({...initial, version:"2.0.0"}).mockResolvedValueOnce(initial);
  await show();
  await click("prepare");
  expect(host.textContent).toContain("2.0.0");
  expect(host.textContent).toContain("8 MB");
  expect(host.textContent).toContain("github.com");
  await click("cancel");
  expect(read).toHaveBeenCalledTimes(2);
  await click("prepare");
  await click("install");
  expect(JSON.parse(String(read.mock.calls[3][1]?.body))).toEqual({application:"codex",action:"install",token:"preview",confirmed:true});
  expect(refresh).toHaveBeenCalledOnce();
  await click("remove");
  expect(read).toHaveBeenCalledTimes(4);
  await click("confirm-remove");
  expect(JSON.parse(String(read.mock.calls[4][1]?.body))).toEqual({application:"codex",action:"remove",version:"2.0.0",confirmed:true});
});

it("keeps a retry entry after metadata failure without uploading or installing anything", async () => {
  read.mockResolvedValueOnce(initial).mockRejectedValueOnce(new Error("private path")).mockResolvedValueOnce(preview);
  await show();
  await click("prepare");
  expect(host.querySelector('[role="alert"]')).not.toBeNull();
  expect(host.textContent).not.toContain("private path");
  await click("prepare");
  expect(host.querySelector('[data-runtime-action="install"]')).not.toBeNull();
});
