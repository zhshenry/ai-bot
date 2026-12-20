import { expect, it, vi } from "vitest";
import { createContactAccess } from "./contact-use.ts";

it("shares only the hint and label up front, then the approved fields once", async () => {
  const row = { id: "a", revision: "v1", label: "Work", hint: "Bookings", name: "Alice",
    phones: ["12345678"], emails: ["alice@example.org"], address: "1 Example Road", address2: "", city: "", region: "", country: "CN", postalCode: "" };
  const store = { contactChoices: () => [{ ...row }], contact: () => row };
  const other = createContactAccess(store, { id: "quill", name: "Quill" })!;
  const access = createContactAccess(store, { id: "pepper", name: "Pepper" })!;
  const menu = JSON.stringify(access.definition);
  expect(menu).toContain("Bookings");
  expect(menu).not.toMatch(/Alice|12345678|Example Road|alice@/);
  const approve = vi.fn(async (_summary: string) => true);
  const abort = new AbortController();
  const request = { contact: "1", purpose: "Event registration", fields: ["name", "address"] };
  const ask = () => access.ask("call", request, abort.signal, approve);
  expect((await ask()).ok).toBe(true);
  expect(other.definition).toEqual(access.definition);
  expect(other.take("call")).toBeUndefined();
  expect((await other.ask("call", request, abort.signal, async () => false)).ok).toBe(false);
  expect(other.take("call")).toBeUndefined();
  const summary = approve.mock.calls[0][0];
  for (const part of ["Pepper", "Work", "Event registration"]) expect(summary).toContain(part);
  expect(summary).not.toContain("Alice");
  expect(JSON.parse(access.take("call")!)).toEqual({ name: "Alice",
    address: { address: row.address, address2: "", city: "", region: "", country: "CN", postalCode: "" } });
  expect(access.take("call")).toBeUndefined();
  await ask();
  row.revision = "v2";
  expect(access.take("call")).not.toContain("Alice");
  expect((await ask()).ok).toBe(false);
  row.revision = "v1";
  await ask();
  abort.abort();
  expect(access.take("call")).not.toContain("Alice");
  expect(approve).toHaveBeenCalledTimes(3);
});
