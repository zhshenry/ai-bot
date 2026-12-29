// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { t } from "@/lib/i18n";
import { StoreSourceContext, type StoreSource } from "@/state/store-context";
import { ImChannelRow, useChannelStates } from "./ImChannelCard";

const read = vi.hoisted(() => vi.fn());
vi.mock("@/state/api", async original => ({ ...await original<typeof import("@/state/api")>(), api: read }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const connected = { enabled: true, state: "connected" };
const disconnected = { enabled: false, state: "disconnected" };

function Channels({ refresh }: { refresh: number }) {
  const [states] = useChannelStates(true, refresh);
  return createElement(ImChannelRow, { channel: "weixin", state: states.weixin, onOpen() {} });
}

function panel() {
  const host = document.createElement("div"), root = createRoot(host);
  const source = { dispatch: vi.fn() } as unknown as StoreSource;
  return {
    text: () => host.querySelector("button")?.lastElementChild?.textContent,
    open: (refresh = 0) => act(async () => root.render(createElement(StoreSourceContext, { value: source }, createElement(Channels, { refresh })))),
    close: () => act(async () => root.render(null)),
    dispose: () => act(async () => root.unmount()),
  };
}

afterEach(() => { read.mockReset(); vi.restoreAllMocks(); });

it("keeps a recent channel result on reopen, checks it again and ignores a superseded response", async () => {
  const app = panel();
  try {
    read.mockResolvedValue(connected);
    await app.open();
    await app.close();
    const slow = Promise.withResolvers<typeof connected>();
    read.mockReturnValue(slow.promise);
    await app.open();
    expect(read).toHaveBeenCalledTimes(6);
    expect(app.text()).toBe(t("apps.connected"));
    read.mockResolvedValue(disconnected);
    await app.open(1);
    expect(app.text()).toBe(t("connectors.action.connect"));
    await act(async () => slow.resolve(connected));
    await app.close();
    read.mockReturnValue(new Promise(() => {}));
    await app.open();
    expect(app.text()).toBe(t("connectors.action.connect"));
  } finally { await app.dispose(); }
});

it("does not show a connection for another store, an expired result or a failed check", async () => {
  const app = panel(), other = panel();
  try {
    read.mockResolvedValue(connected);
    await app.open();
    await app.close();
    read.mockReturnValue(new Promise(() => {}));
    await other.open();
    expect(other.text()).toBe(t("connectors.action.checkStatus"));
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 31_000);
    await app.open();
    expect(app.text()).toBe(t("connectors.action.checkStatus"));
    read.mockRejectedValue(new Error("offline"));
    await app.open(1);
    expect(app.text()).toContain(t("hub.attention"));
  } finally { await app.dispose(); await other.dispose(); }
});
