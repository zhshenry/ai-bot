import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { runWeb, type WebContext } from "../connector-packages/web.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { acknowledgeWrite, hasPendingWrites, reserveWrite } from "./pending-write.ts";

let dataDir: string;
beforeEach(() => { dataDir = mkdtempSync(join(tmpdir(), "aibot-write-")); });
afterEach(async () => { await removeTempDir(dataDir); });

const operation = ["create", "https://example.invalid", "fixture-title"];
const directory = () => join(dataDir, "browser", "pending-writes");

it("allows only the first sender and requires the original scope to acknowledge", () => {
  expect(reserveWrite(dataDir, operation, "a")).toBe(true);
  expect(reserveWrite(dataDir, operation, "b")).toBe(false);
  expect(acknowledgeWrite(dataDir, operation, "b")).toBe(false);
  expect(acknowledgeWrite(dataDir, operation)).toBe(false);
  expect(reserveWrite(dataDir, operation, "a")).toBe(false);
  expect(acknowledgeWrite(dataDir, operation, "a")).toBe(true);
  expect(reserveWrite(dataDir, operation, "b")).toBe(true);
});

it("keeps an incomplete reservation blocked even if a restart interrupted its write", () => {
  expect(reserveWrite(dataDir, operation)).toBe(true);
  const file = join(directory(), readdirSync(directory())[0]);
  writeFileSync(file, "{");
  expect(acknowledgeWrite(dataDir, operation)).toBe(false);
  expect(reserveWrite(dataDir, operation)).toBe(false);
  expect(readFileSync(file, "utf8")).toBe("{");
});

const web = { url: "https://example.invalid/orders", account: "#account", query: "#orders",
  fields: { title: "#title", owner: "#owner" }, submit: "#create", success: "#receipt" };
const response = (data: unknown) => ({ content: [{ type: "text", text: JSON.stringify(data) }] });
const page = { tab: "t1", url: web.url, heldByPerson: false };

async function submit(session: string, account: string, lost = false) {
  const agentRpc = vi.fn<WebContext["browser"]["agentRpc"]>()
    .mockResolvedValueOnce(response(page))
    .mockResolvedValueOnce(response({ status: "ready", text: "Create" }))
    .mockResolvedValueOnce(response(page));
  if (lost) agentRpc.mockRejectedValueOnce(new Error("response lost"));
  else agentRpc.mockResolvedValueOnce(response({ status: "confirmed" }));
  const context = {
    writeDir: dataDir, browser: { agentRpc }, target: { session, key: "bot:" + session },
    approve: async () => true, grant: () => ({ url: web.url, account, write: true }),
  };
  const values = lost ? { title: "fixture-title", owner: "fixture-owner" } : { owner: "fixture-owner", title: "fixture-title" };
  const result = await runWeb(context, web, { action: "submit", values });
  return { result, calls: agentRpc.mock.calls.length };
}

it("does not resubmit a lost web write from another session or block an independent account", async () => {
  expect(await submit("a", "fixture-account", true)).toEqual({ result: { status: "unknown" }, calls: 4 });
  expect(await submit("b", "fixture-account")).toEqual({ result: { status: "unknown" }, calls: 3 });
  expect(await submit("c", "other-account")).toEqual({ result: { status: "confirmed" }, calls: 4 });
  const files = readdirSync(directory());
  expect(files).toHaveLength(1);
  expect(readFileSync(join(directory(), files[0]), "utf8")).not.toMatch(/fixture-|example\.invalid/);
});

it.each([false, true])("requires a human receipt for the same account and never resends (unrelated damaged record %s)", async damaged => {
  await submit("a","fixture-account",true);
  const read = async (account: string, yes: boolean) => {
    const agentRpc = vi.fn<WebContext["browser"]["agentRpc"]>().mockResolvedValueOnce(response(page))
      .mockResolvedValueOnce(response({ status:"read", text:"fixture result" }));
    const reviewReceipt = vi.fn(async () => yes);
    expect(await runWeb({ writeDir:dataDir, browser:{agentRpc}, target:{session:"a",key:"bot:a"},
      approve:async () => false, grant:() => ({url:web.url,account,write:true}), reviewReceipt }, web, {action:"query"}))
      .toMatchObject({status:"read"});
    expect(agentRpc).toHaveBeenCalledTimes(2);
    return reviewReceipt;
  };
  expect(await read("other-account",true)).not.toHaveBeenCalled();
  expect(await read("fixture-account",false)).toHaveBeenCalledTimes(1);
  expect(hasPendingWrites(dataDir)).toBe(true);
  const broken = join(directory(), "0".repeat(64) + ".json");
  if (damaged) writeFileSync(broken, "{");
  expect(await read("fixture-account",true)).toHaveBeenCalledTimes(1);
  expect(await read("fixture-account",true)).not.toHaveBeenCalled();
  expect(hasPendingWrites(dataDir)).toBe(damaged);
  if (damaged) expect(readFileSync(broken, "utf8")).toBe("{");
  expect(await submit("b","fixture-account")).toEqual({result:{status:"unknown"},calls:3});
  expect(readdirSync(directory()).filter(file => file.endsWith(".json"))).toEqual(damaged ? ["0".repeat(64) + ".json"] : []);
});
