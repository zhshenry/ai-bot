import { expect, test } from "vitest";
import { materials, target } from "./read.ts";

const site = "codehub-g.huawei.com", repo = "team/demo";
const root = "https://" + site + "/" + repo;
test("only a single HTTPS link on the selected site can select a repository", () => {
  expect(target(root + "/-/merge_requests/123/diffs", site)).toMatchObject({ name: repo, mr: "123" });
  expect(target("检视 " + root + "/merge-requests/7。", site)).toMatchObject({ name: repo, mr: "7" });
  for (const link of ["http://" + site + "/a/b", root + " " + root, root + "/../secret", root + "/issues/0", root + "/%2e%2e", "https://" + site + ".example.org/a/b"]) {
    expect(() => target(link, site)).toThrow("link");
  }
});

test("pagination, missing diffs and an updated head are reported independently", async () => {
  let version = 0;
  const refs = { base_sha: "a".repeat(40), head_sha: "b".repeat(40) };
  const result = await materials(async path => {
    if (path.includes("/notes?")) return path.endsWith("page=1") ? Array.from({ length: 30 }, (_, n) => ({ body: String(n) })) : [{ body: "last note" }];
    if (path.endsWith("/changes")) return { diff_refs: refs, overflow: true, changes: [{ old_path: "image", new_path: "image", diff: "" }] };
    return { iid: 7, title: "Update", state: "opened", diff_refs: version++ ? { ...refs, head_sha: "c".repeat(40) } : refs };
  }, site, repo, 1, 2, root + "/merge_requests/7");
  expect(result.report).toMatchObject({ partial: true, changed: true, files: 0, notes: 31 });
  expect(result.content).toContain("last note");
  expect(result.content).toContain("image");
});

test("never mix changes from a different version", async () => {
  const sha = "a".repeat(40);
  await expect(materials(async path => path.endsWith("/changes") ? { sha: "b".repeat(40), changes: [] } : path.includes("/notes?") ? [] :
    { iid: 7, title: "Update", state: "opened", sha }, site, repo, 1, 2, root + "/merge_requests/7")).rejects.toThrow("version");
});

test("issue, file and repository queries stay in the approved project", async () => {
  const calls: string[] = [];
  const read = async (path: string) => {
    calls.push(path);
    if (path.endsWith("issues/5")) return { iid: 5, title: "Fixture", state: "opened" };
    if (path.includes("repository/files/")) return { encoding: "base64", content: "Zm9v", file_path: "src/app.ts" };
    return [];
  };
  const ask = (text: string) => materials(read, site, repo, 12, 45, text);
  expect((await ask(root + "/issues/5")).content).toContain("Fixture");
  expect((await ask(root + "/files?ref=main&filePath=src%2Fapp.ts")).content).toContain("foo");
  for (const question of ["待我检视的 MR", "我创建的 MR", "Issue", "最近提交", "分支", "tags", "目录"]) await ask("CodeHub " + question);
  expect(calls.map(path => path.split("&per_page")[0]?.replace("?per_page=30&page=1", ""))).toEqual([
    "projects/12/issues/5", "projects/12/issues/5/notes", "projects/12/repository/files/src%2Fapp.ts?ref=main",
    "projects/12/merge_requests?state=opened&reviewer_id=45", "projects/12/merge_requests?author_id=45", "projects/12/issues?assignee_id=45",
    "projects/12/repository/commits", "projects/12/repository/branches", "projects/12/repository/tags", "projects/12/repository/tree",
  ]);
  await expect(ask(root + "/files?filePath=..%2Fsecret")).rejects.toThrow("link");
});
