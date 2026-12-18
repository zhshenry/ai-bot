# Reads registered Windows launchers only. Never execute a registry command or print its arguments.
$ErrorActionPreference = 'Stop'
$handlers = foreach ($scheme in 'HWWeLink', 'welinksoftclient', 'CloudLink') {
    $key = "Registry::HKEY_CLASSES_ROOT\$scheme\shell\open\command"
    $record = [ordered]@{ scheme = $scheme; registered = Test-Path -LiteralPath $key }
    if ($record.registered) {
        $command = (Get-Item -LiteralPath $key).GetValue('')
        if ($command -match '^\s*"?([a-zA-Z]:\\[^"]+?\.exe)"?(?:\s|$)') {
            $file = $Matches[1]
            if ([IO.Path]::GetFileName($file) -in 'WeLink.exe','HuaweiMeeting.exe','HuaweiMeetingAPP.exe' -and
                [IO.DriveInfo]::new([IO.Path]::GetPathRoot($file)).DriveType -eq 'Fixed' -and
                (Test-Path -LiteralPath $file -PathType Leaf)) {
                $info = (Get-Item -LiteralPath $file).VersionInfo
                $record.executable = [IO.Path]::GetFileName($file)
                $record.version = $info.FileVersion
                $record.sha256 = (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash
            }
        }
    }
    [pscustomobject]$record
}
[pscustomobject]@{
    handlers = $handlers
    cliOnPath = [bool](Get-Command welink-cli.exe -CommandType Application -ErrorAction SilentlyContinue)
} | ConvertTo-Json -Depth 4
