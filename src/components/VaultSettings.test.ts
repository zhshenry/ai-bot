// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { t } from "@/lib/i18n";

const fixture = vi.hoisted(() => ({ api: vi.fn(), dispatch: vi.fn(), admin: true as boolean | null, config: null as { cloudHome?: boolean; team?: { id: string; name: string } } | null }));
vi.mock("@/state/store", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/state/store")>(),
  api: fixture.api,
  useStore: () => ({ state: { bots: [{ id: "pepper", name: "Pepper" }, { id: "quill", name: "Quill" }], config: fixture.config }, dispatch: fixture.dispatch }),
}));
vi.mock("@/lib/use-owner-or-admin", () => ({ useOwnerOrAdmin: () => fixture.admin }));
const { VaultSettings } = await import("./VaultSettings");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement;
let root: Root;

const CARD_LOGIN = { id: "l1", site: "example.com", hosts: ["example.com", "login.microsoftonline.com"], exactHost: false, username: "alice@example.com", hasTotp: true, source: "card", bots: ["pepper"], createdAt: 1, lastUsedAt: Date.now() - 120_000 };
const SHARED_LOGIN = { id: "l2", site: "example.org", hosts: ["crm.example.org"], exactHost: false, username: "team", hasTotp: false, source: "settings", bots: "all", createdAt: 2 };
const TENANT_LOGIN = { id: "l3", site: "okta.com", hosts: ["acme.okta.com"], exactHost: true, username: "ops", hasTotp: false, source: "settings", bots: "all", createdAt: 3 };
const VAULT_LOGIN = { id: "1password:v1:i1:example.com", site: "example.com", hosts: ["vault.example.com"], exactHost: false, username: "vault-user", hasTotp: false, source: "1password", bots: "all", createdAt: 0 };
const OFF = { connected: false };

beforeEach(() => {
  fixture.api.mockReset();
  fixture.dispatch.mockReset();
  fixture.admin = true;
  fixture.config = null;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

async function render() {
  await act(async () => root.render(createElement(VaultSettings)));
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
}
const button = (label: string) => [...document.body.querySelectorAll("button")].find((candidate) => (candidate.getAttribute("aria-label") ?? candidate.textContent) === label)!;
async function click(label: string) { await act(async () => button(label).click()); }
async function type(name: string, value: string) {
  const input = document.body.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
async function submit() {
  await act(async () => { host.querySelector<HTMLFormElement>("[data-login-form]")!.requestSubmit(); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
}

it("saves multiple contact numbers without a Bot picker or Bot list", async () => {
  fixture.api.mockResolvedValue({ logins: [], secrets: [], onePassword: OFF });
  await render();
  await click("Add");
  await click(t("contact.add"));
  const form = document.querySelector<HTMLFormElement>("[data-vault-contact]")!;
  expect(form.querySelector("[name=bots]")).toBeNull();
  await act(async () => { form.requestSubmit(); });
  expect(document.body.textContent).toContain(t("contact.empty"));
  await type("name", "Alice");
  await type("phones", "12345678");
  await click(t("contact.addPhone"));
  const phones = form.querySelectorAll<HTMLInputElement>("[name=phones]");
  expect(phones).toHaveLength(2);
  phones[1].value = "87654321";
  await type("emails", "alice@example.org");
  await act(async () => { form.requestSubmit(); });
  expect(fixture.api.mock.calls[1][0]).toBe("/api/vault/contacts");
  const saved = JSON.parse(fixture.api.mock.calls[1][1].body);
  expect(saved).not.toHaveProperty("bots");
  expect(saved).toMatchObject({
    name: "Alice", phones: ["12345678", "87654321"], emails: ["alice@example.org"],
  });
  expect(document.querySelector("[data-vault-contact]")).toBeNull();
});

describe("Settings → Vault: logins", () => {
  it.each([
    { connected: false },
    { connected: true, items: 2, vaults: [{ id: "v1", title: "Legacy vault", items: 2, bots: "all" }] },
    { connected: true, error: "Historical error" },
  ])("does not expose retired password-manager controls for %j", async onePassword => {
    fixture.api.mockResolvedValueOnce({ logins: [CARD_LOGIN], secrets: [], onePassword });
    await render();
    expect(host.querySelector('[data-login-row="example.com"]')).not.toBeNull();
    expect(host.querySelector("[data-onepassword]")).toBeNull();
    expect(host.textContent).not.toMatch(/1Password|Legacy vault|Historical error/u);
    expect(fixture.api.mock.calls.map(call => call[0])).toEqual(["/api/vault"]);
  });

  it("does not reopen the retired team integration for an admin", async () => {
    fixture.config = { team: { id: "team", name: "Acme" } };
    fixture.api.mockResolvedValueOnce({ logins: [SHARED_LOGIN], secrets: [], onePassword: { connected: true } });
    await render();
    expect(host.querySelector('[data-login-row="example.org"]')).not.toBeNull();
    expect(host.querySelector("[data-onepassword]")).toBeNull();
    expect(button("Connect 1Password")).toBeUndefined();
    expect(fixture.api.mock.calls.map(call => call[0])).toEqual(["/api/vault"]);
  });

  it("ignores stored provider logins while preserving the local login and never showing a token", async () => {
    fixture.api.mockResolvedValueOnce({ logins: [CARD_LOGIN, VAULT_LOGIN], secrets: [], onePassword: { connected: true, token: "fixture-not-a-real-token" } });
    await render();
    expect(host.querySelectorAll("[data-login-row]")).toHaveLength(1);
    expect(host.textContent).toContain("alice@example.com");
    expect(host.innerHTML).not.toContain("vault-user");
    expect(host.innerHTML).not.toContain("fixture-not-a-real-token");
    expect(fixture.api.mock.calls.map(call => call[0])).toEqual(["/api/vault"]);
  });

  it("keeps saved local items while ignoring retired provider status", async () => {
    fixture.api.mockResolvedValueOnce({ logins: [CARD_LOGIN], secrets: [], onePassword: OFF,
      bitwarden: { connected: true, account: "retired@example.test", items: 1 }, bitwardenSecrets: { connected: true, items: 1 } });
    await render();
    expect(host.querySelector('[data-login-row="example.com"]')).not.toBeNull();
    expect(host.querySelector('[data-onepassword]')).toBeNull();
    expect(button("Connect 1Password")).toBeUndefined();
    expect(host.textContent).not.toMatch(/Bitwarden|retired@example/iu);
    expect(fixture.api).toHaveBeenCalledTimes(1);
    expect(fixture.api).toHaveBeenCalledWith("/api/vault");
  });

  it("lists each login by site, the sign-in hosts it also fills on, username, 2FA, source, who may use it and last use", async () => {
    fixture.api.mockResolvedValueOnce({ logins: [CARD_LOGIN, SHARED_LOGIN, TENANT_LOGIN], onePassword: OFF });
    await render();
    expect(fixture.api).toHaveBeenCalledWith("/api/vault");
    const rows = [...host.querySelectorAll("[data-login-row]")].map((row) => row.textContent);
    expect(rows[0]).toContain("example.com");
    expect(rows[0]).toContain("alice@example.com");
    expect(rows[0]).toContain("Also signs in on login.microsoftonline.com");
    expect(rows[0]).toContain("2FA");
    expect(rows[0]).toContain("Saved from a chat · Pepper · Used 2 min ago");
    expect(rows[1]).toContain("Added here · All bots · Not used yet");
    expect(rows[1]).toContain("Also signs in on crm.example.org");
    expect(rows[2]).toContain("Only on acme.okta.com");
    expect(host.querySelector("[data-logins-list]")!.querySelectorAll("input")).toHaveLength(0);
  });

  it("adds a login for the bots chosen, and keeps nothing it was typed once saved", async () => {
    fixture.api.mockResolvedValueOnce({ logins: [], onePassword: OFF }).mockResolvedValueOnce({ login: SHARED_LOGIN }).mockResolvedValueOnce({ logins: [SHARED_LOGIN], onePassword: OFF });
    await render();
    expect(host.textContent).toContain("Nothing saved yet.");
    await click("Add");
    await click("Add a login");
    await type("site", "crm.example.org");
    await type("username", "team");
    await type("password", "fake-typed-pass");
    await act(async () => { [...host.querySelectorAll<HTMLInputElement>('input[type="radio"]')][1]!.click(); });
    await act(async () => { host.querySelector<HTMLInputElement>('fieldset input[type="checkbox"]')!.click(); });
    await submit();
    expect(fixture.api).toHaveBeenNthCalledWith(2, "/api/logins", { method: "POST", body: JSON.stringify({ site: "crm.example.org", username: "team", password: "fake-typed-pass", bots: ["pepper"], exactHost: true }) });
    expect(host.querySelector("[data-login-form]")).toBeNull();
    expect(host.innerHTML).not.toContain("fake-typed-pass");
  });

  it("only allows sibling hosts when explicitly requested", async () => {
    fixture.api.mockResolvedValueOnce({ logins: [], onePassword: OFF }).mockResolvedValueOnce({ login: TENANT_LOGIN }).mockResolvedValueOnce({ logins: [TENANT_LOGIN], onePassword: OFF });
    await render();
    await click("Add");
    await click("Add a login");
    await type("site", "acme.okta.com");
    await type("password", "fake-tenant-pass");
    const exact = host.querySelector<HTMLInputElement>('input[name="exactHost"]')!;
    expect(exact.checked).toBe(true);
    expect(exact.closest("label")!.textContent).toBe("Only fill on this host");
    await act(async () => { exact.click(); });
    await submit();
    expect(fixture.api).toHaveBeenNthCalledWith(2, "/api/logins", { method: "POST", body: JSON.stringify({ site: "acme.okta.com", username: "", password: "fake-tenant-pass", bots: "all", exactHost: false }) });
  });

  it("names a login and clears the name without sending the password again", async () => {
    const named = { ...TENANT_LOGIN, name: "Production" };
    fixture.api.mockResolvedValueOnce({ logins: [] }).mockResolvedValueOnce({ login: named })
      .mockResolvedValueOnce({ logins: [named] }).mockResolvedValueOnce({ login: TENANT_LOGIN }).mockResolvedValueOnce({ logins: [TENANT_LOGIN] });
    await render();
    await click("Add");
    await click("Add a login");
    await type("site", "acme.okta.com");
    await type("loginName", " Production ");
    await type("password", "fake-tenant-pass");
    await submit();
    expect(JSON.parse(fixture.api.mock.calls[1]![1].body)).toMatchObject({ name: "Production", exactHost: true });
    expect(host.querySelector("[data-login-row]")!.textContent).toContain("Only on acme.okta.com");
    await click("Change the login for Production");
    expect(host.querySelector<HTMLInputElement>('input[name="loginName"]')!.value).toBe("Production");
    await type("loginName", "");
    await submit();
    expect(JSON.parse(fixture.api.mock.calls[3]![1].body)).toEqual({ name: "", bots: "all" });
    expect(button("Change the login for acme.okta.com")).toBeDefined();
  });

  it("replaces a password, keeps the 2FA key unless asked, and changes who may use it", async () => {
    fixture.api.mockResolvedValueOnce({ logins: [CARD_LOGIN], onePassword: OFF }).mockResolvedValueOnce({ login: CARD_LOGIN }).mockResolvedValueOnce({ logins: [CARD_LOGIN], onePassword: OFF });
    await render();
    await click("Change the login for example.com");
    expect(host.querySelector<HTMLInputElement>('input[name="password"]')!.value).toBe("");
    await type("password", "fake-new-pass");
    await act(async () => { host.querySelector<HTMLInputElement>('input[type="radio"]')!.click(); });
    await submit();
    expect(fixture.api).toHaveBeenNthCalledWith(2, "/api/logins/l1", { method: "PATCH", body: JSON.stringify({ password: "fake-new-pass", bots: "all" }) });
  });

  it("keeps a login to its sign-in hosts, or lets it fill on its whole site again", async () => {
    fixture.api.mockResolvedValueOnce({ logins: [CARD_LOGIN], onePassword: OFF }).mockResolvedValueOnce({ login: CARD_LOGIN }).mockResolvedValueOnce({ logins: [CARD_LOGIN], onePassword: OFF });
    await render();
    await click("Change the login for example.com");
    const exact = host.querySelector<HTMLInputElement>('input[name="exactHost"]')!;
    expect(exact.closest("label")!.textContent).toBe("Only on example.com, login.microsoftonline.com, not elsewhere on example.com");
    await act(async () => { exact.click(); });
    await submit();
    expect(fixture.api).toHaveBeenNthCalledWith(2, "/api/logins/l1", { method: "PATCH", body: JSON.stringify({ bots: ["pepper"], exactHost: true }) });
  });

  it("moves a login to another site, and sends the site only when it changed", async () => {
    fixture.api.mockResolvedValueOnce({ logins: [SHARED_LOGIN], onePassword: OFF }).mockResolvedValueOnce({ login: SHARED_LOGIN }).mockResolvedValueOnce({ logins: [SHARED_LOGIN], onePassword: OFF });
    await render();
    await click("Change the login for crm.example.org");
    expect(host.querySelector<HTMLInputElement>('input[name="site"]')!.value).toBe("crm.example.org");
    await type("site", "d1abc.cloudfront.net");
    await submit();
    expect(fixture.api).toHaveBeenNthCalledWith(2, "/api/logins/l2", { method: "PATCH", body: JSON.stringify({ site: "d1abc.cloudfront.net", bots: "all" }) });
  });

  it("keeps every sign-in host when the site is only written differently", async () => {
    fixture.api.mockResolvedValueOnce({ logins: [CARD_LOGIN], onePassword: OFF }).mockResolvedValueOnce({ login: CARD_LOGIN }).mockResolvedValueOnce({ logins: [CARD_LOGIN], onePassword: OFF });
    await render();
    await click("Change the login for example.com");
    await type("site", "https://EXAMPLE.com/login");
    await submit();
    expect(fixture.api).toHaveBeenNthCalledWith(2, "/api/logins/l1", { method: "PATCH", body: JSON.stringify({ bots: ["pepper"] }) });
  });

  it("deletes only on a second click", async () => {
    fixture.api.mockResolvedValueOnce({ logins: [CARD_LOGIN], onePassword: OFF }).mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce({ logins: [], onePassword: OFF });
    await render();
    await click("Delete the login for example.com");
    expect(fixture.api).toHaveBeenCalledTimes(1);
    expect(document.activeElement?.textContent).toBe(t("approval.action.cancel"));
    await click(t("approval.action.cancel"));
    expect(fixture.api).toHaveBeenCalledTimes(1);
    await click("Delete the login for example.com");
    await click(t("approval.action.confirm"));
    expect(fixture.api).toHaveBeenNthCalledWith(2, "/api/logins/l1", { method: "DELETE" });
  });

  it("is for admins only", async () => {
    fixture.admin = false;
    await render();
    expect(fixture.api).not.toHaveBeenCalled();
    expect(host.textContent).toContain("Only an admin of this installation can see and change the Vault.");
  });

  it("shows a Team Cloud member only the secrets they gave bots in their own chats, which they can delete and nothing more", async () => {
    fixture.admin = false;
    fixture.config = { team: { id: "acme", name: "Acme" } };
    const own = { id: "s9", name: "Stripe secret key", source: "card", bots: ["pepper"], createdAt: 1, updatedAt: 1 };
    fixture.api.mockResolvedValueOnce({ logins: [], secrets: [own], onePassword: OFF }).mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce({ logins: [], secrets: [], onePassword: OFF });
    await render();
    expect(fixture.api).toHaveBeenCalledWith("/api/vault");
    expect(host.textContent).toContain("Only you can use them, in your own chats with that bot");
    expect([...host.querySelectorAll("[data-secret-row]")].map((row) => row.textContent)).toEqual([expect.stringContaining("Saved from a chat · Pepper")]);
    for (const absent of ["Add", "Change Stripe secret key"]) expect(button(absent), absent).toBeUndefined();
    for (const selector of ["[data-onepassword]", "[data-vault-keys]", "[data-vault-filter]"]) expect(host.querySelector(selector), selector).toBeNull();
    await click("Delete Stripe secret key");
    await click(t("approval.action.confirm"));
    expect(fixture.api).toHaveBeenNthCalledWith(2, "/api/vault/secrets/s9", { method: "DELETE" });
    expect(host.textContent).toContain("A key you type into a bot's card in your own chat shows here.");
  });
});

describe("Settings → Vault: keys and secrets", () => {
  const SAVED = { id: "s1", name: "Stripe secret key", source: "card", bots: ["pepper"], createdAt: 1, updatedAt: 1 };
  const LINKED = { id: "1password:v1:i9", name: "Notion token", fields: [], source: "linked", provider: "1password", bots: "all", readOnly: true };
  const listed = (secrets: unknown[] = [SAVED, LINKED]) => ({ logins: [CARD_LOGIN], secrets, onePassword: OFF });
  const shown = () => [...host.querySelectorAll("[data-login-row], [data-secret-row]")].map((row) => row.getAttribute("data-login-row") ?? row.getAttribute("data-secret-row"));
  async function fill(selector: string, value: string) {
    const field = host.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector)!;
    const proto = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    await act(async () => {
      Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(field, value);
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }
  async function send(form: string) {
    await act(async () => { host.querySelector<HTMLFormElement>(`[data-${form}]`)!.requestSubmit(); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  }

  it("finds named logins by name or host even with a shared suffix", async () => {
    const first = { ...TENANT_LOGIN, name: "Payroll" };
    const second = { ...TENANT_LOGIN, id: "l4", hosts: ["other.okta.com"], name: "Warehouse" };
    fixture.api.mockResolvedValueOnce({ logins: [first, second], secrets: [] });
    await render();
    expect(host.querySelectorAll("[data-login-row]")).toHaveLength(2);
    await fill("[data-vault-search]", "payroll");
    expect(host.querySelector("[data-login-row]")!.textContent).toContain("acme.okta.com");
    expect(host.querySelectorAll("[data-login-row]")).toHaveLength(1);
    await fill("[data-vault-search]", "other.okta.com");
    expect(host.querySelector("[data-login-row]")!.textContent).toContain("Warehouse");
  });

  it("lists saved secrets beside logins, filters retired linked values, and preserves search and kind filters", async () => {
    fixture.api.mockResolvedValueOnce(listed());
    await render();
    expect(shown()).toEqual(["example.com", "Stripe secret key"]);
    expect(host.querySelector('[data-secret-row="Stripe secret key"]')!.textContent).toContain("Saved from a chat · Pepper · Not used yet");
    expect(host.querySelector('[data-secret-row="Notion token"]')).toBeNull();
    expect(host.querySelector("[data-logins-list]")!.querySelectorAll("input")).toHaveLength(0);
    await fill("[data-vault-search]", "stripe");
    expect(shown()).toEqual(["Stripe secret key"]);
    await fill("[data-vault-search]", "nothing like it");
    expect(host.querySelector("[data-vault-none]")!.textContent).toBe("Nothing matches your search.");
    await fill("[data-vault-search]", "");
    await act(async () => host.querySelector<HTMLButtonElement>('[data-vault-filter="logins"]')!.click());
    expect(shown()).toEqual(["example.com"]);
    await act(async () => host.querySelector<HTMLButtonElement>('[data-vault-filter="secrets"]')!.click());
    expect(shown()).toEqual(["Stripe secret key"]);
  });

  it("adds a secret for the bots chosen, and keeps nothing it was typed once saved", async () => {
    fixture.api.mockResolvedValueOnce(listed([])).mockResolvedValueOnce({ secret: SAVED }).mockResolvedValueOnce(listed());
    await render();
    await click("Add");
    await click("Add a secret");
    await fill('input[name="secretName"]', " Stripe secret key ");
    await fill('input[name="secretValue"]', "sk_test_fake-typed-secret");
    expect(host.querySelector<HTMLInputElement>('input[name="secretValue"]')!.type).toBe("password");
    await send("secret-form");
    expect(fixture.api).toHaveBeenNthCalledWith(2, "/api/vault/secrets", { method: "POST", body: JSON.stringify({ name: "Stripe secret key", value: "sk_test_fake-typed-secret", bots: "all" }) });
    expect(host.querySelector("[data-secret-form]")).toBeNull();
    expect(host.innerHTML).not.toContain("sk_test_fake-typed-secret");
  });

  it("renames a secret and changes who may use it without touching its value, and deletes it on a second click", async () => {
    fixture.api.mockResolvedValueOnce(listed()).mockResolvedValueOnce({ secret: SAVED }).mockResolvedValueOnce(listed())
      .mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce(listed([LINKED]));
    await render();
    await click("Change Stripe secret key");
    expect(host.querySelector<HTMLInputElement>('input[name="secretValue"]')!.value).toBe("");
    await fill('input[name="secretName"]', "Stripe live key");
    await act(async () => { host.querySelector<HTMLInputElement>('[data-secret-form] input[type="radio"]')!.click(); });
    await send("secret-form");
    expect(fixture.api).toHaveBeenNthCalledWith(2, "/api/vault/secrets/s1", { method: "PATCH", body: JSON.stringify({ name: "Stripe live key", bots: "all" }) });
    await click("Delete Stripe secret key");
    expect(fixture.api).toHaveBeenCalledTimes(3);
    await click(t("approval.action.confirm"));
    expect(fixture.api).toHaveBeenNthCalledWith(4, "/api/vault/secrets/s1", { method: "DELETE" });
  });

  it("says which MCP servers lost their key when a secret is deleted", async () => {
    fixture.api.mockResolvedValueOnce(listed()).mockResolvedValueOnce({ ok: true, keysOff: ["stripe", "notion"] }).mockResolvedValueOnce(listed([LINKED]));
    await render();
    await click("Delete Stripe secret key");
    await click(t("approval.action.confirm"));
    expect(host.querySelector("[data-vault-keys-off]")?.textContent).toContain("stripe, notion");
  });

  it("imports a pasted .env file as one secret per line", async () => {
    fixture.api.mockImplementation(async (path: string) => (path === "/api/vault" ? listed([]) : { secret: SAVED }));
    await render();
    await click("Add");
    await click("Paste a .env file");
    await fill('textarea[name="envText"]', "# keys\nexport STRIPE_SECRET_KEY=sk_test_fake-one\nNOTION_TOKEN=\"fake two\"\n");
    await send("env-form");
    const posts = fixture.api.mock.calls.filter(([, init]) => (init as RequestInit | undefined)?.method === "POST").map(([, init]) => JSON.parse(String((init as RequestInit).body)));
    expect(posts).toEqual([{ name: "STRIPE_SECRET_KEY", value: "sk_test_fake-one", bots: "all" }, { name: "NOTION_TOKEN", value: "fake two", bots: "all" }]);
    expect(host.querySelector<HTMLTextAreaElement>('textarea[name="envText"]')!.value).toBe("");
    expect(host.querySelector("[data-env-form] [role=status]")!.textContent).toBe("Saved to the Vault: 2.");
  });

});

describe("Settings → Vault with My Cloud", () => {
  afterEach(() => { delete (window as { ogb?: unknown }).ogb; });
  const where = (site: string) => host.querySelector(`[data-login-row="${site}"] [data-login-where]`)?.textContent;

  it("without My Cloud says nothing of sides; on My Cloud itself says its logins are its own and sends nothing", async () => {
    (window as { ogb?: unknown }).ogb = { cloudLogins: { state: vi.fn().mockResolvedValue({ cloud: null }), send: vi.fn() } };
    fixture.api.mockResolvedValueOnce({ logins: [SHARED_LOGIN], onePassword: OFF });
    await render();
    expect(host.querySelector("[data-logins-sides]")).toBeNull();
    expect(host.querySelector("[data-also-cloud]")).toBeNull();
    expect(where("example.org")).toBeUndefined();
    act(() => root.unmount());
    root = createRoot(host);
    delete (window as { ogb?: unknown }).ogb;
    fixture.config = { cloudHome: true };
    fixture.api.mockResolvedValueOnce({ logins: [SHARED_LOGIN], onePassword: OFF });
    await render();
    expect(host.querySelector("[data-logins-cloud-own]")!.textContent).toContain("come here by themselves");
    expect(host.querySelector("[data-also-cloud]")).toBeNull();
  });
});
