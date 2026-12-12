# Registers two Windows scheduled tasks for the AI Reel Studio:
#   "AI Reel Studio - Office"      starts the office server when you log in
#   "AI Reel Studio - Daily Reel"  starts one reel every day at the time in studio.config.json (default 07:00)
# Run once:  powershell -ExecutionPolicy Bypass -File scripts\install-schedule.ps1
# Remove:    Unregister-ScheduledTask -TaskName "AI Reel Studio*" -Confirm:$false
$root = Split-Path -Parent $PSScriptRoot
$node = (Get-Command node).Source
$cfg  = Get-Content (Join-Path $root 'studio.config.json') -Raw | ConvertFrom-Json
$time = $cfg.dailyRunTime

$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Hours 8)

$office = New-ScheduledTaskAction -Execute $node -Argument "`"$root\server\server.mjs`"" -WorkingDirectory $root
Register-ScheduledTask -TaskName 'AI Reel Studio - Office' -Action $office -Trigger (New-ScheduledTaskTrigger -AtLogOn) -Settings $settings -Force | Out-Null

$daily = New-ScheduledTaskAction -Execute $node -Argument "`"$root\orchestrator\run.mjs`"" -WorkingDirectory $root
Register-ScheduledTask -TaskName 'AI Reel Studio - Daily Reel' -Action $daily -Trigger (New-ScheduledTaskTrigger -Daily -At $time) -Settings $settings -Force | Out-Null

Write-Host "Scheduled: office at logon, one reel daily at $time. Office: http://localhost:$($cfg.port)"
