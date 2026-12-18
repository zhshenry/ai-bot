import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { hashFile } from "./release-assets.mjs";

const installer = process.argv[2];
const directory = join(dirname(installer), "metadata");
mkdirSync(directory, { recursive: true });
writeFileSync(join(directory, "stage.sha256"), await hashFile(installer));
