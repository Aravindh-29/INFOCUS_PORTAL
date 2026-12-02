$ErrorActionPreference = 'Stop'
$portalRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$existing = Get-NetTCPConnection -LocalPort 3200 -State Listen -ErrorAction SilentlyContinue
if ($existing) { Write-Output 'Port 3200 is already in use. Check the running portal before starting another instance.'; exit 1 }
$nodePath = (Get-Command node).Source
$serverPath = Join-Path $portalRoot 'node_modules/next/dist/bin/next'
$process = Start-Process -FilePath $nodePath -ArgumentList 'node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port 3200' -WorkingDirectory $portalRoot -WindowStyle Hidden -RedirectStandardOutput (Join-Path $portalRoot 'portal-start.log') -RedirectStandardError (Join-Path $portalRoot 'portal-error.log') -PassThru
Write-Output "Portal started as PID $($process.Id). Open http://localhost:3200"
& (Join-Path $PSScriptRoot 'start-worker.ps1')
