using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Security.Cryptography;
using System.Web.Script.Serialization;
using Microsoft.Win32.SafeHandles;

internal static class Program
{
    [StructLayout(LayoutKind.Sequential)] struct FileInfo { public uint Attributes, CreatedLow, CreatedHigh, AccessLow, AccessHigh, WrittenLow, WrittenHigh, Volume, SizeHigh, SizeLow, Links, IndexHigh, IndexLow; }
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern SafeFileHandle CreateFile(string name, uint access, uint share, IntPtr security, uint creation, uint flags, IntPtr template);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool GetFileInformationByHandle(SafeFileHandle file, out FileInfo info);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern uint GetFinalPathNameByHandle(SafeFileHandle file, StringBuilder name, uint length, uint flags);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool SetFileInformationByHandle(SafeFileHandle file, int kind, ref int disposition, uint size);

    static int FileAction(string manifestPath)
    {
        try
        {
            var value = new JavaScriptSerializer { MaxJsonLength = 40 * 1024 * 1024 }.Deserialize<Dictionary<string, object>>(File.ReadAllText(manifestPath));
            var target = (string)value["path"]; var operation = (string)value["operation"];
            if (!Path.IsPathRooted(target) || (operation != "write" && operation != "delete")) throw new IOException("Invalid protected file operation.");
            using (var handle = CreateFile(target, operation == "delete" ? 0x80010000u : 0xC0000000u, 0, IntPtr.Zero, 3, 0x00200000, IntPtr.Zero))
            {
                if (handle.IsInvalid) throw new Win32Exception(Marshal.GetLastWin32Error());
                FileInfo info; Require(GetFileInformationByHandle(handle, out info));
                if ((info.Attributes & 0x410) != 0 || info.Links != 1 || info.SizeHigh != 0 || info.SizeLow > 25 * 1024 * 1024) throw new IOException("Protected changes require an ordinary single-link file no larger than 25 MB.");
                var actual = new StringBuilder(32768); if (GetFinalPathNameByHandle(handle, actual, (uint)actual.Capacity, 0) == 0) throw new Win32Exception(Marshal.GetLastWin32Error());
                string actualPath = actual.ToString(); if (actualPath.StartsWith("\\\\?\\UNC\\")) actualPath = "\\\\" + actualPath.Substring(8); else if (actualPath.StartsWith("\\\\?\\")) actualPath = actualPath.Substring(4);
                if (!String.Equals(Path.GetFullPath(target), actualPath, StringComparison.OrdinalIgnoreCase)) throw new IOException("The file path was redirected before execution.");
                ulong id = ((ulong)info.IndexHigh << 32) | info.IndexLow;
                if (id.ToString() != (string)value["expected_file_id"] || info.Volume.ToString() != (string)value["expected_device_id"]) throw new IOException("The file was replaced before execution.");
                using (var stream = new FileStream(handle, operation == "delete" ? FileAccess.Read : FileAccess.ReadWrite))
                {
                    var original = new byte[(int)stream.Length]; int offset = 0, count;
                    while (offset < original.Length && (count = stream.Read(original, offset, original.Length - offset)) > 0) offset += count;
                    string hash; using (var sha = SHA256.Create()) hash = BitConverter.ToString(sha.ComputeHash(original)).Replace("-", "").ToLowerInvariant();
                    if (offset != original.Length || hash != (string)value["expected_sha256"]) throw new IOException("The file changed before execution.");
                    if (operation == "delete") { int remove = 1; Require(SetFileInformationByHandle(handle, 4, ref remove, 4)); }
                    else
                    {
                        var data = Convert.FromBase64String((string)value["content_base64"]);
                        if (data.Length > 25 * 1024 * 1024) throw new IOException("Protected changes are limited to 25 MB.");
                        try { stream.Position = 0; stream.Write(data, 0, data.Length); stream.SetLength(data.Length); stream.Flush(true); }
                        catch { stream.Position = 0; stream.Write(original, 0, original.Length); stream.SetLength(original.Length); stream.Flush(true); throw; }
                    }
                }
            }
            Console.WriteLine("{\"ok\":true}"); return 0;
        }
        catch (Exception error) { Console.Error.WriteLine("Protected file operation refused: " + error.Message); return 125; }
    }

    static void Require(bool result) { if (!result) throw new Win32Exception(Marshal.GetLastWin32Error()); }

    static int Main(string[] args)
    {
        Console.OutputEncoding = new UTF8Encoding(false);
        if (args.Length != 2 || args[0] != "--file-action") { Console.Error.WriteLine("A private file action manifest is required."); return 125; }
        return FileAction(args[1]);
    }
}
