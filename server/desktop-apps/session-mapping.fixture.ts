import { onTestFinished } from "vitest";
import { sources } from "../../scripts/release/connector-apps.ts";
import { readSource } from "../../scripts/release/connector-publish.ts";
import type { DesktopPeerId } from "../../shared/desktop-peer.ts";
import { switchConnector } from "../connector-packages/runtime.ts";

export function enableDesktopTitles(id: DesktopPeerId | "workbuddy-desktop" | "codeai-desktop") {
  const { files } = readSource(sources().folders.get(id)!, id);
  switchConnector(id, { instance: id, config: files["connector.json"], tools: files["manifest.json"].tools, adapter: files["adapter.js"] });
  onTestFinished(() => switchConnector(id, undefined));
}
