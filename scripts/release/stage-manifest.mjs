import { readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { hashFile } from "./release-assets.mjs";

const root = join(dirname(process.argv[2]), "win-unpacked");
const checks = [];
async function visit(relative) {
  for (const entry of readdirSync(join(root, relative), { withFileTypes: true })) {
    const name = join(relative, entry.name);
    if (entry.isDirectory()) { await visit(name); continue; }
    if (!entry.isFile() || /["$\r\n]/.test(name)) throw new Error("Invalid update entry: " + name);
    const digest = await hashFile(join(root, name));
    checks.push(`!insertmacro VerifyAiBotFile "${name}" "${digest}"`);
  }
}
await visit("");
if (!checks.length) throw new Error("Empty Windows update payload");
writeFileSync(process.argv[3], "\uFEFF" + checks.join("\n") + "\n");
