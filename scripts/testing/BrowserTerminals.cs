using System;
using System.Runtime.InteropServices;
using System.Text;

public static class BrowserTerminals
{
    private delegate bool Visit(IntPtr window, IntPtr data);
    [DllImport("user32.dll")] private static extern bool EnumWindows(Visit visit, IntPtr data);
    [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr window);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int GetClassName(IntPtr window, StringBuilder name, int size);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int GetWindowText(IntPtr window, StringBuilder title, int size);

    public static void List()
    {
        var buffer = new StringBuilder(2048);
        if (!EnumWindows((window, data) => {
            if (!IsWindowVisible(window)) return true;
            GetClassName(window, buffer, buffer.Capacity);
            string name = buffer.ToString();
            if (name != "ConsoleWindowClass" && name != "CASCADIA_HOSTING_WINDOW_CLASS") return true;
            GetWindowText(window, buffer, buffer.Capacity);
            string title = buffer.ToString();
            if (title.IndexOf("chrome-headless-shell", StringComparison.OrdinalIgnoreCase) >= 0 ||
                title.IndexOf("aibot-headless.exe", StringComparison.OrdinalIgnoreCase) >= 0)
                Console.WriteLine(window);
            return true;
        }, IntPtr.Zero)) throw new InvalidOperationException("Cannot enumerate visible browser terminals");
    }
}
