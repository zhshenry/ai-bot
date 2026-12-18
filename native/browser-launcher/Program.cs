using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;

internal static class Program
{
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
    private static extern int GetModuleFileName(IntPtr module, StringBuilder path, int size);

    private static int Main()
    {
        // agent-browser passes a \\?\ path that .NET Framework rejects in AppDomain.BaseDirectory.
        var path = new StringBuilder(32768);
        int length = GetModuleFileName(IntPtr.Zero, path, path.Capacity);
        if (length == 0 || length == path.Capacity) return 1;
        string module = path.ToString();
        // agent-browser 0.45 quotes argv[0] and each Chrome argument separately.
        string command = Environment.CommandLine;
        int end = command[0] == '"' ? command.IndexOf('"', 1) + 1 : command.IndexOf(' ');
        var start = new ProcessStartInfo {
            FileName = module.Substring(0, module.LastIndexOf('\\') + 1) + "chrome-headless-shell.exe",
            Arguments = end < 0 ? "" : command.Substring(end).TrimStart(),
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardInput = true
        };
        try {
            using (var chrome = Process.Start(start)) {
                chrome.StandardInput.Close();
                chrome.WaitForExit();
                return chrome.ExitCode;
            }
        } catch (System.ComponentModel.Win32Exception error) {
            Console.Error.WriteLine(error.Message);
            return 1;
        }
    }
}
