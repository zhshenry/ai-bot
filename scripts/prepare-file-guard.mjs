import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
if (process.platform !== "win32") throw new Error("The protected file runner is built on Windows.");
const compiler = join(process.env.SystemRoot ?? "C:\\Windows", "Microsoft.NET", "Framework64", "v4.0.30319", "csc.exe");
if (!existsSync(compiler)) throw new Error("The Windows .NET Framework C# compiler is required to build the protected runner.");
const output = join(root, ".aibot-scratch", "build", "native", "file-guard", "win32-x64", "aibot-file-guard.exe");
mkdirSync(dirname(output), { recursive: true });
execFileSync(compiler, ["/nologo", "/target:exe", "/platform:x64", "/optimize+", "/r:System.Web.Extensions.dll", `/out:${output}`, join(root, "native", "file-guard", "Program.cs")], { stdio: "inherit", windowsHide: true });
console.log(output);
