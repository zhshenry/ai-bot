import { expect, it } from "vitest";
import { emptyHtml, mainDocumentFailure, watchDocument } from "./document.ts";
import type { CdpPage } from "./cdp/page.ts";

const url = "https://example.test/article?id=1";
const root = { children: [{ nodeName: "HTML", children: [
  { nodeName: "HEAD", childNodeCount: 0 }, { nodeName: "BODY", childNodeCount: 0 },
] }] };

it("only declares a completely empty HTML document empty", () => {
  expect(emptyHtml({ root })).toBe(true);
  expect(emptyHtml({})).toBe(false);
  for (const key of ["HEAD", "BODY"]) {
    const other = structuredClone(root);
    other.children[0]!.children.find(n => n.nodeName === key)!.childNodeCount++;
    expect(emptyHtml({ root: other })).toBe(false);
  }
});

it("binds the old driver's fresh document error to the actual top frame and loader", () => {
  const frame = { id: "target", loaderId: "main", url };
  const failures = new Map([["child", 403]]);
  const result = (change = {}) => mainDocumentFailure({ frameTree: { frame: { ...frame, ...change } } }, "target", url + "#top", failures);
  expect(result()).toBeUndefined();
  failures.set("main", 429);
  expect(result()).toEqual({ status: 429 });
  for (const change of [{ url: url + "2" }, { id: "another" }, { parentId: "other" }, { loaderId: "old" }]) {
    expect(result(change)).toBeUndefined();
  }
});

it("never borrows emptiness from another CDP navigation or takes a stale status", async () => {
  const page = { documentResponse: { url, loaderId: "previous", status: 403 }, lifecycle: { loaderId: "previous" },
    session: { send: async () => ({ root }) } };
  const watch = watchDocument(page as unknown as CdpPage, url, () => false);
  expect(await watch()).toBeUndefined();
  page.documentResponse = { url: url + "other", loaderId: "current", status: 403 };
  expect(await watch()).toBeUndefined();
  page.documentResponse = { url, loaderId: "current", status: 403 };
  expect(await watch()).toEqual({ status: 403 });
  page.lifecycle.loaderId = "current";
  expect(await watch()).toEqual({ status: 403, empty: true });
  page.session.send = async () => { page.lifecycle.loaderId = "other"; return { root }; };
  expect(await watch()).toEqual({ status: 403 });
});
