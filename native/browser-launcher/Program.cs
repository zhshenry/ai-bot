using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;

internal static class Program
{
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
    private static extern int GetModuleFileName(IntPtr module, StringBuilder path, int size);

    [StructLayout(LayoutKind.Sequential)]
    private struct StartupInfo {
        public int Size;
        public IntPtr Reserved, Desktop, Title;
        public int X, Y, Width, Height, Columns, Rows, Fill, Flags;
        public ushort ShowWindow, ReservedSize;
        public IntPtr ReservedData, Input, Output, Error;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct ProcessInfo {
        public IntPtr Process, Thread;
        public uint ProcessId, ThreadId;
    }

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
    private static extern void GetStartupInfo(out StartupInfo info);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern bool CreateProcess(string file, StringBuilder command, IntPtr processAttributes,
        IntPtr threadAttributes, bool inherit, uint flags, IntPtr environment, string directory,
        ref StartupInfo startup, out ProcessInfo process);
    [DllImport("kernel32.dll")]
    private static extern uint WaitForSingleObject(IntPtr handle, uint timeout);
    [DllImport("kernel32.dll")]
    private static extern bool GetExitCodeProcess(IntPtr handle, out int code);
    [DllImport("kernel32.dll")]
    private static extern bool CloseHandle(IntPtr handle);

    // libuv passes the Chrome DevTools pipe handles (CRT descriptors 3 and 4) in STARTUPINFO.lpReserved2.
    private static int LaunchPipe(ProcessStartInfo start)
    {
        StartupInfo startup;
        GetStartupInfo(out startup);
        if (startup.ReservedData == IntPtr.Zero || startup.ReservedSize < 49 ||
            Marshal.ReadInt32(startup.ReservedData) != 5) return 1;
        startup.Size = Marshal.SizeOf(typeof(StartupInfo));
        startup.Flags = 0x100;
        ProcessInfo child;
        var command = new StringBuilder("\"" + start.FileName + "\" " + start.Arguments);
        if (!CreateProcess(start.FileName, command, IntPtr.Zero, IntPtr.Zero, true, 0x08000000,
            IntPtr.Zero, null, ref startup, out child)) {
            Console.Error.WriteLine(new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error()).Message);
            return 1;
        }
        CloseHandle(child.Thread);
        try {
            int code;
            return WaitForSingleObject(child.Process, uint.MaxValue) == 0 &&
                GetExitCodeProcess(child.Process, out code) ? code : 1;
        } finally { CloseHandle(child.Process); }
    }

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
        if (Array.IndexOf(Environment.GetCommandLineArgs(), "--remote-debugging-pipe") >= 0)
            return LaunchPipe(start);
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
