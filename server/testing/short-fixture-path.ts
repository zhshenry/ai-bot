import { execFileSync } from "node:child_process";
import { join } from "node:path";

export function shortFixturePath(value: string): string {
  if (process.platform !== "win32") return value;
  const script = `Add-Type 'using System.Text; using System.Runtime.InteropServices; public static class ShortPath { [DllImport("kernel32.dll", CharSet=CharSet.Unicode)] public static extern uint GetShortPathName(string path, StringBuilder result, uint size); }'; $buffer = New-Object System.Text.StringBuilder 4096; if ([ShortPath]::GetShortPathName('${value.replaceAll("'", "''")}',$buffer,4096) -eq 0) { throw 'Short path unavailable' }; $buffer.ToString()`;
  return execFileSync(join(process.env.SystemRoot!, "System32", "WindowsPowerShell", "v1.0", "powershell.exe"),
    ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")], { encoding: "utf8" }).trim();
}
