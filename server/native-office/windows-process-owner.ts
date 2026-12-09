export const windowsProcessOwnerScript = String.raw`
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Security.Principal;
public static class AiBotProcessOwner {
  [DllImport("kernel32.dll", SetLastError = true)]
  static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
  [DllImport("advapi32.dll", SetLastError = true)]
  static extern bool OpenProcessToken(IntPtr process, uint access, out IntPtr token);
  [DllImport("advapi32.dll", SetLastError = true)]
  static extern bool GetTokenInformation(IntPtr token, int kind, IntPtr data, uint size, out uint required);
  [DllImport("kernel32.dll")]
  static extern bool CloseHandle(IntPtr handle);
  public static string Sid(uint pid) {
    IntPtr process = OpenProcess(0x1000, false, pid);
    if (process == IntPtr.Zero) return null;
    try {
      IntPtr token;
      if (!OpenProcessToken(process, 8, out token)) return null;
      try {
        uint required;
        GetTokenInformation(token, 1, IntPtr.Zero, 0, out required);
        if (required == 0) return null;
        IntPtr data = Marshal.AllocHGlobal((int)required);
        try {
          if (!GetTokenInformation(token, 1, data, required, out required)) return null;
          return new SecurityIdentifier(Marshal.ReadIntPtr(data)).Value;
        } finally { Marshal.FreeHGlobal(data); }
      } finally { CloseHandle(token); }
    } finally { CloseHandle(process); }
  }
}
'@
`;
