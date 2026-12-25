# Starts Fichette's helper, hidden, each time Windows starts. Run with -Remove to undo.
param([switch]$Remove)
$link = Join-Path ([Environment]::GetFolderPath('Startup')) 'Fichette helper.lnk'
if ($Remove) { Remove-Item $link -ErrorAction SilentlyContinue; 'Removed. The helper will not start next time.'; return }
$shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut($link)
$shortcut.TargetPath = "$env:SystemRoot\System32\conhost.exe"
$shortcut.Arguments = "--headless powershell.exe -NoProfile -ExecutionPolicy Bypass -File `"$PSScriptRoot\serve.ps1`" -NoBrowser"
$shortcut.WorkingDirectory = $PSScriptRoot
$shortcut.Save()
Start-Process explorer.exe "`"$link`""
'Installed and started.'