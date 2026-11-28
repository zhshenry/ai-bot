import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { canonicalJson, parsePackageDocument } from "../shared/package-format.ts";
import { writeShareFolder } from "../shared/share-folder.ts";
import { fetchGithubFolder } from "./share-github.ts";

const RAW = "https://raw.githubusercontent.com";
const team = parsePackageDocument(JSON.parse(readFileSync(join(import.meta.dirname, "..", "shared", "package-fixtures", "full-team.v2.json"), "utf8")));

/** A stand-in for raw.githubusercontent.com: the files of one folder, and the requests it was sent. */
function stubGithub(base: string, files: Record<string, string | Uint8Array>) {
  const asked: Array<{ url: string; redirect?: RequestInit["redirect"] }> = [];
  const fetcher = (async (url: string, init?: RequestInit) => {
    asked.push({ url, redirect: init?.redirect });
    const path = url.startsWith(`${base}/`) ? url.slice(base.length + 1) : null;
    const body = path === null ? undefined : files[path];
    if (body === undefined) return new Response("Not Found", { status: 404 });
    return new Response(typeof body === "string" ? body : new Uint8Array(body), { status: 200 });
  }) as typeof fetch;
  return { fetcher, asked };
}

describe("GitHub gallery template folders", () => {
  it("fetches the manifest, then only the skills and pictures it names, without following redirects", async () => {
    const base = `${RAW}/acme/teams/abc123/teams/sales-desk`;
    const { fetcher, asked } = stubGithub(base, { ...writeShareFolder(team, "department"), "skills/extra/SKILL.md": "never asked for" });
    const folder = await fetchGithubFolder(base, fetcher);
    expect(folder.kind === "package" && folder.scope).toBe("department");
    expect(folder.kind === "package" && folder.document.package.skills?.entries.map((skill) => skill.name)).toEqual(["pricing-policy", "research-brief", "objection-handling"]);
    expect(asked.map((call) => call.url.slice(base.length + 1))).toEqual(["bot.md", "team.md", "skills/pricing-policy/SKILL.md", "skills/research-brief/SKILL.md", "skills/objection-handling/SKILL.md", "avatars/lead.png"]);
    expect(asked.every((call) => call.redirect === "error")).toBe(true);
  });

  it.each(["references/C# examples.md", "references/URL%20encoding.md", "references/space in name.md", "references/中文指南.md"])("reads the complete gallery template over HTTP when a skill file is named %s", async (path) => {
    const input = structuredClone(team);
    input.package.skills!.entries[0]!.files = [{ path, content: `# Reference\nRead ${path}.\n` }];
    const document = parsePackageDocument(input);
    const files = writeShareFolder(document, "department");
    const prefix = "/acme/teams/main/teams/helper/";
    const requested: string[] = [];
    const server = createServer((request, response) => {
      const pathname = decodeURIComponent(new URL(request.url!, "http://localhost").pathname);
      const relative = pathname.startsWith(prefix) ? pathname.slice(prefix.length) : "";
      requested.push(relative);
      const body = files[relative];
      if (body === undefined) { response.writeHead(404); response.end("Not Found"); return; }
      response.end(typeof body === "string" ? body : Buffer.from(body));
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      const address = server.address();
      if (!address || typeof address === "string") throw new Error("No fixture port");
      const origin = `http://127.0.0.1:${address.port}`;
      const fetcher = ((url: string, init?: RequestInit) => {
        expect(url.startsWith(`${RAW}/`)).toBe(true);
        return fetch(`${origin}${url.slice(RAW.length)}`, init);
      }) as typeof fetch;
      const folder = await fetchGithubFolder(`${RAW}/acme/teams/main/teams/helper`, fetcher);
      expect(folder.kind).toBe("package");
      if (folder.kind !== "package") throw new Error("Not a package");
      expect(canonicalJson(folder.document)).toBe(canonicalJson(document));
      expect(requested).toContain(`skills/pricing-policy/${path}`);
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("reports a missing gallery template folder", async () => {
    await expect(fetchGithubFolder(`${RAW}/acme/empty/main`, stubGithub(`${RAW}/x`, {}).fetcher)).rejects.toThrow(/No bot.md or team.md/);
  });

  it("refuses a file larger than the cap even when GitHub doesn't say its size", async () => {
    const { fetcher } = stubGithub(`${RAW}/acme/big/main`, { "team.md": "x".repeat(1_100_000) });
    await expect(fetchGithubFolder(`${RAW}/acme/big/main`, fetcher)).rejects.toThrow(/larger than 4 MB/);
  });

});
