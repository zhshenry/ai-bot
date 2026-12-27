import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { expect, it } from "vitest";
import { removeTempDir } from "../../server/testing/cleanup.ts";
import { NODE_REQUIRE } from "../server-bundle-banner.mjs";

it("loads the JSX compiler in a Node ESM bundle and compiles a first interactive answer", async () => {
  const dir = mkdtempSync(join(tmpdir(), "aibot-card-bundle-"));
  try {
    const outfile = join(dir, "compiler.mjs");
    await build({
      entryPoints: ["server/intelligent-ui/compile.ts"], bundle: true, platform: "node", target: "node20",
      format: "esm", banner: NODE_REQUIRE, outfile, logLevel: "silent",
    });
    const sample = '默认 5 小时。\n```aibot-ui\nfunction Hours(){const [n,setN]=useState(5);return <Slider label="工时" value={n} min={1} max={8} step={1} onChange={setN}/>}\n```';
    const output = execFileSync(process.execPath, ["--input-type=module", "-e", [
      `import { parseAnswer } from ${JSON.stringify(pathToFileURL(outfile).href)};`,
      `console.log(JSON.stringify(parseAnswer(${JSON.stringify(sample)})));`,
    ].join("\n")], { encoding: "utf8", timeout: 15000 });
    const reply = JSON.parse(output);
    expect(reply.text).toBe("默认 5 小时。");
    expect(reply.blocks[1]).toMatchObject({ kind: "interactive", program: { version: 1, slots: 1 } });
  } finally {
    await removeTempDir(dir);
  }
}, 30000);
