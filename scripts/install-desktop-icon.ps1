# Creates "AI Reel Studio" shortcuts on the Desktop and in the Start menu.
# Run once: powershell -ExecutionPolicy Bypass -File scripts\install-desktop-icon.ps1
$root = Split-Path -Parent $PSScriptRoot
$ico  = Join-Path $root 'assets\studio.ico'
if (-not (Test-Path $ico)) { node (Join-Path $root 'scripts\make-icon.mjs') | Out-Null }
$vbs  = Join-Path $root 'scripts\launch-studio.vbs'
$ws   = New-Object -ComObject WScript.Shell
$places = @([Environment]::GetFolderPath('Desktop'), (Join-Path ([Environment]::GetFolderPath('Programs')) ''))
foreach ($dir in $places) {
  $lnk = $ws.CreateShortcut((Join-Path $dir 'AI Reel Studio.lnk'))
  $lnk.TargetPath = "$env:SystemRoot\System32\wscript.exe"
  $lnk.Arguments = "`"$vbs`""
  $lnk.WorkingDirectory = $root
  $lnk.IconLocation = "$ico,0"
  $lnk.Description = 'AI Reel Studio: your autonomous reel team'
  $lnk.Save()
}
Write-Host "Shortcut created on the Desktop and in the Start menu."
