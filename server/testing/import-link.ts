import { symlinkSync } from "node:fs";
import { dirname } from "node:path";

export function linkPrivateFile(target: string, link: string) {
  try {
    symlinkSync(target, link);
  } catch (error) {
    // Windows without Developer Mode may allow only directory junctions.
    if (process.platform !== "win32" || (error as NodeJS.ErrnoException).code !== "EPERM") throw error;
    symlinkSync(dirname(target), link, "junction");
  }
}
