param([string]$Installer, [string]$Install, [string]$Evidence, [int]$Port)
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_OS -ne 'Windows') { throw 'Visible NSIS acceptance requires a disposable Windows Actions runner' }
Add-Type -AssemblyName System.Drawing
Add-Type @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public class InstallWindow {
  public delegate bool ChildCallback(IntPtr hwnd, IntPtr param);
  [StructLayout(LayoutKind.Sequential)] public struct Rect { public int Left, Top, Right, Bottom; }
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hwnd);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hwnd, out Rect rect);
  [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr hwnd, IntPtr dc, uint flags);
  [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr hwnd, ChildCallback callback, IntPtr param);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr hwnd, StringBuilder name, int size);
  public static bool HasProgress(IntPtr hwnd) {
    bool found = false;
    EnumChildWindows(hwnd, (child, param) => {
      var name = new StringBuilder(256); GetClassName(child, name, name.Capacity);
      if (name.ToString() == "msctls_progress32" && IsWindowVisible(child)) found = true;
      return true;
    }, IntPtr.Zero);
    return found;
  }
}
'@
function Save-Window([IntPtr]$Window, [string]$Path) {
  $rect = New-Object InstallWindow+Rect
  if (-not [InstallWindow]::GetWindowRect($Window, [ref]$rect)) { throw 'Window bounds unavailable' }
  $bitmap = New-Object Drawing.Bitmap(($rect.Right - $rect.Left), ($rect.Bottom - $rect.Top))
  $graphics = [Drawing.Graphics]::FromImage($bitmap)
  try {
    $dc = $graphics.GetHdc()
    try { if (-not [InstallWindow]::PrintWindow($Window, $dc, 2)) { throw 'Window capture failed' } }
    finally { $graphics.ReleaseHdc($dc) }
    $bitmap.Save($Path, [Drawing.Imaging.ImageFormat]::Png)
  } finally { $graphics.Dispose(); $bitmap.Dispose() }
}
$executable = Join-Path $Install 'AI Bot.exe'
$automatic = $null
try {
  $setup = Start-Process -FilePath $Installer -ArgumentList @('--force-run', "/D=$Install") -PassThru -WindowStyle Normal
  $visible = $null
  $deadline = (Get-Date).AddSeconds(45)
  do {
    $setup.Refresh()
    $window = $setup.MainWindowHandle
    if ($window -ne [IntPtr]::Zero -and [InstallWindow]::IsWindowVisible($window) -and [InstallWindow]::HasProgress($window)) {
      Save-Window $window (Join-Path $Evidence 'nsis-progress.png')
      $visible = @{ pid = $setup.Id; title = $setup.MainWindowTitle; visibleProgress = $true }
      break
    }
    if ($setup.HasExited) { break }
    Start-Sleep -Milliseconds 100
  } while ((Get-Date) -lt $deadline)
  if (-not $visible) { throw 'A visible NSIS progress control was not observed' }
  if (-not $setup.WaitForExit(180000) -or $setup.ExitCode -ne 0) { throw 'NSIS installation did not finish successfully' }
  $deadline = (Get-Date).AddSeconds(90)
  do {
    $owned = Get-CimInstance Win32_Process -Filter "Name = 'AI Bot.exe'" | Where-Object { $_.ExecutablePath -ieq $executable -and $_.CommandLine -notmatch '--type=' } | Select-Object -First 1
    if ($owned) {
      $automatic = Get-Process -Id $owned.ProcessId
      $automatic.Refresh()
      if ($automatic.MainWindowHandle -ne [IntPtr]::Zero -and [InstallWindow]::IsWindowVisible($automatic.MainWindowHandle)) {
        try {
          $health = Invoke-RestMethod -Uri "http://127.0.0.1:$Port/api/health" -TimeoutSec 2
          if ($health.app -eq 'ai-bot') { break }
        } catch { $healthError = $_.Exception.Message }
      }
    }
    Start-Sleep -Milliseconds 200
  } while ((Get-Date) -lt $deadline)
  if (-not $automatic -or $health.app -ne 'ai-bot') { throw 'The installer did not automatically open a healthy application' }
  Save-Window $automatic.MainWindowHandle (Join-Path $Evidence 'nsis-auto-start.png')
  @{ progress = $visible; automaticStartup = @{ pid = $automatic.Id; executable = $executable; title = $automatic.MainWindowTitle }; status = 'passed' } | ConvertTo-Json -Depth 4 -Compress
} catch {
  $observed = @(Get-CimInstance Win32_Process -Filter "Name = 'AI Bot.exe'" | Select-Object ProcessId,ParentProcessId,ExecutablePath,CommandLine)
  @{ expectedExecutable = $executable; port = $Port; processes = $observed; health = $health; healthError = $healthError; window = $(if ($automatic) { @{ handle = $automatic.MainWindowHandle.ToInt64(); title = $automatic.MainWindowTitle } }) } | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath (Join-Path $Evidence 'automatic-startup-diagnostic.json') -Encoding UTF8
  if ($automatic -and $automatic.MainWindowHandle -ne [IntPtr]::Zero) { Save-Window $automatic.MainWindowHandle (Join-Path $Evidence 'automatic-startup-failure.png') }
  $logRoots = @($env:APPDATA, [Environment]::GetFolderPath('ApplicationData')) | Select-Object -Unique
  $index = 0
  foreach ($root in $logRoots) {
    $logDirectory = Join-Path $root 'AI Bot/logs'
    if (Test-Path -LiteralPath $logDirectory) {
      foreach ($file in @(Get-ChildItem -LiteralPath $logDirectory -File -Filter '*.log')) {
        Get-Content -LiteralPath $file.FullName -Tail 120 | Set-Content -LiteralPath (Join-Path $Evidence "automatic-$index-$($file.Name)") -Encoding UTF8
        $index++
      }
    }
  }
  throw
} finally {
  if ($automatic -and -not $automatic.HasExited) {
    & taskkill.exe /PID $automatic.Id /T /F | Out-Null
    if (-not $automatic.WaitForExit(20000)) { throw 'The isolated automatic startup did not exit' }
  }
}
