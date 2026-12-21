import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { DESKTOP_APPS } from "../../shared/desktop-apps";
import { NATIVE_APPS } from "../../shared/native-cli";
import { NATIVE_OFFICE_APPS } from "../../shared/native-office";
import { IM_CHANNELS } from "../components/ImChannelCard";
import { HOSTED_MCP_APPS } from "./hosted-mcp-apps";

it("accounts for every public migration entry once and keeps the Cursor CLI alias separate from Desktop", () => {
  const inventory = readFileSync("docs/requirements/shared/rel007-domestic-app-catalog-and-im-channels/connector-inventory.md", "utf8");
  const ids = [...inventory.matchAll(/^\| ([a-z][a-z-]*) \|/gm)].map(row => row[1]);
  const expected = [
    ...HOSTED_MCP_APPS.map(app => app.id), ...IM_CHANNELS, "email",
    ...NATIVE_OFFICE_APPS.filter(id => id !== "welink" && id !== "weclaw"),
    ...DESKTOP_APPS.map(app => app.id),
    ...NATIVE_APPS.map(app => app.instanceId).filter(id => id !== "cursor"),
  ];
  expect(ids.sort()).toEqual(expected.sort());
  expect(new Set(ids).size).toBe(30);
  expect(ids).toEqual(expect.arrayContaining(["trae-cn", "qoder-cn", "workbuddy-code"]));
  expect(ids).toContain("cursor-desktop");
  expect(ids).not.toContain("cursor");
});
