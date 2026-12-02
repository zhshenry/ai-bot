import { rm } from "node:fs/promises";
import { existsSync, lstatSync } from "node:fs";

const generatedPaths = [
  ".aibot-scratch/build",
  "release",
  "electron/resources/speech-helper",
  "electron/resources/AI Bot Speech.app",
];

if ([".aibot-scratch", ".aibot-scratch/build"].some(path => existsSync(path) && lstatSync(path).isSymbolicLink())) throw new Error("Invalid build cleanup path");

await Promise.all(
  generatedPaths.map((path) => rm(path, { recursive: true, force: true })),
);
