$ErrorActionPreference = 'Stop'
$portalRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$workerPidPath = Join-Path $portalRoot '.approval-worker.pid'
if (Test-Path -LiteralPath $workerPidPath) {
 $workerPidText = (Get-Content -LiteralPath $workerPidPath -Raw).Trim()
 if ($workerPidText -match '^\d+$') {
  $existingWorker = Get-CimInstance Win32_Process -Filter "ProcessId = $workerPidText" -ErrorAction SilentlyContinue
  if ($existingWorker -and $existingWorker.CommandLine -like "*$portalRoot*approval-worker.ts*") { Write-Output "Approval worker already running as PID $workerPidText"; exit 0 }
 }
}
$nodePath = (Get-Command node).Source
$workerPath = Join-Path $portalRoot 'scripts/approval-worker.ts'
$workerArguments = '--env-file-if-exists=.env.local --experimental-strip-types "' + $workerPath + '"'
$workerProcess = Start-Process -FilePath $nodePath -ArgumentList $workerArguments -WorkingDirectory $portalRoot -WindowStyle Hidden -RedirectStandardOutput (Join-Path $portalRoot 'approval-worker.log') -RedirectStandardError (Join-Path $portalRoot 'approval-worker-error.log') -PassThru
Set-Content -LiteralPath $workerPidPath -Value $workerProcess.Id
Write-Output "Approval worker started as PID $($workerProcess.Id)"
