$ErrorActionPreference = 'Stop'
$paths = @(
  'C:/Program Files/WeClaw Desktop/resources/bundled/opencode/weclaw-cli.exe',
  'C:/Program Files (x86)/UniAssistant/resources/bundled/opencode/weclaw-cli.exe',
  (Join-Path $env:LOCALAPPDATA 'Programs/WeClaw Desktop'),
  (Join-Path $env:LOCALAPPDATA 'Programs/UniAssistant'),
  (Join-Path $env:USERPROFILE '.local/share/weclaw')
)
$vendor = 'C:/Myself/vibe_coding/cmo_workbench/vendor/weclaw/weclaw-cli.exe'
$metadata = if (Test-Path -LiteralPath $vendor) {
  $item = Get-Item -LiteralPath $vendor
  @{ path = $item.FullName; length = $item.Length; sha256 = (Get-FileHash -LiteralPath $vendor -Algorithm SHA256).Hash.ToLowerInvariant(); fileVersion = $item.VersionInfo.FileVersion; productVersion = $item.VersionInfo.ProductVersion; versionFlag = 'Prior read-only --version probe returned unknown flag and help; no semantic version inferred. Not executed again.' }
} else { @{ present = $false } }
$processes = @(Get-CimInstance Win32_Process -Filter "Name LIKE '%weclaw%' OR Name LIKE '%UniAssistant%'" | Select-Object Name,ProcessId,ExecutablePath)
$registry = @(foreach ($key in @('HKLM:/Software/Microsoft/Windows/CurrentVersion/Uninstall/*','HKLM:/Software/WOW6432Node/Microsoft/Windows/CurrentVersion/Uninstall/*','HKCU:/Software/Microsoft/Windows/CurrentVersion/Uninstall/*')) {
  Get-ItemProperty -Path $key -ErrorAction SilentlyContinue | Where-Object DisplayName -Match 'WeClaw|UniAssistant|员工助手' | Select-Object DisplayName,DisplayVersion,InstallLocation
})
$result = @{
  checkedAt = [DateTime]::UtcNow.ToString('o'); paths = @($paths | ForEach-Object { @{ path = $_; present = Test-Path -LiteralPath $_ } }); processes = $processes; installedEntries = $registry; bundledCli = $metadata;
  vendor = @{ version = 'unverified'; doc = 'unverified'; gateway = 'unverified'; sseSchema = 'unverified'; agentMappingSchema = 'unverified'; historySchema = 'unverified'; reason = 'No verified Desktop process or local vendor profile found. No HTTP sent to arbitrary ports. Synthetic schema is not vendor evidence.' }
}
$destination = [IO.Path]::GetFullPath('.aibot-scratch/verify-evidence/weclaw-remaining-20261210/protocol.json')
$result | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath $destination -Encoding utf8NoBOM
$result | Select-Object checkedAt,@{Name='desktopProcesses';Expression={$_.processes.Count}},@{Name='installedEntries';Expression={$_.installedEntries.Count}}
