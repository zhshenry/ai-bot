import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "release", "npm");
const app = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));

for (const required of [".aibot-scratch/build/server/index.js", ".aibot-scratch/build/server/ai-bot.js", ".aibot-scratch/build/ui/index.html"]) {
  if (!existsSync(join(root, required))) {
    console.error(`missing ${required}: run \`pnpm build:server && pnpm exec vite build\` first`);
    process.exit(1);
  }
}

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync(join(root, ".aibot-scratch/build/server"), join(out, "dist-server"), { recursive: true });
cpSync(join(root, ".aibot-scratch/build/ui"), join(out, "dist"), { recursive: true });
if (existsSync(join(root, "skills"))) cpSync(join(root, "skills"), join(out, "skills"), { recursive: true });
cpSync(join(root, "LICENSE"), join(out, "LICENSE"));
cpSync(join(root, "NOTICE"), join(out, "NOTICE"));

// The bin lives next to the bundle so serverEntry() finds index.js by path.
writeFileSync(join(out, "cli.js"), `#!/usr/bin/env node\nimport "./dist-server/ai-bot.js";\n`);

writeFileSync(
  join(out, "package.json"),
  JSON.stringify(
    {
      name: app.name,
      private: true,
      version: app.version,
      description: app.description,
      license: "Apache-2.0",
      type: "module",
      bin: { "ai-bot": "cli.js" },
      dependencies: {
        "@duckdb/node-api": app.dependencies["@duckdb/node-api"],
        "@resvg/resvg-js": app.dependencies["@resvg/resvg-js"],
      },
      files: ["cli.js", "dist-server", "dist", "skills", "LICENSE", "README.md"],
      engines: { node: ">=24" },
      repository: app.repository,
      homepage: app.homepage,
      keywords: ["ai-bot", "agents", "self-hosted", "server"],
    },
    null,
    2,
  ) + "\n",
);

writeFileSync(join(out, "README.md"), "# AI Bot\n\nLocal server build. Requires Node 24+.\n\nRun `node cli.js serve --local` from this folder. Automatic release installation and updates are not configured.\n\nSource: https://github.com/zhshenry/ai-bot\n\nSee LICENSE and NOTICE for license and attribution.\n");
