param([Parameter(Mandatory = $true)][string]$Archive)
$ErrorActionPreference = 'Stop'
$archivePath = (Resolve-Path -LiteralPath $Archive).Path
if ([IO.Path]::GetExtension($archivePath) -ne '.zip') { throw 'Expected the AI Bot portable ZIP.' }
Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem
$zip = [IO.Compression.ZipFile]::Open($archivePath, [IO.Compression.ZipArchiveMode]::Update)
try {
  $feed = $zip.GetEntry('resources/app-update.yml')
  if ($null -ne $feed) { $feed.Delete() }
} finally { $zip.Dispose() }
