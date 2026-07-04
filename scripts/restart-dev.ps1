# 仅重启 hey煤球 Node 开发服务，不停止 Docker / WSL 相关进程。
# 8080 端口可能同时被 com.docker.backend、wslrelay、node 占用，禁止按端口盲杀。

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$serverProcs = Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
  Where-Object { $_.CommandLine -match 'server\.ts' }

if ($serverProcs) {
  foreach ($proc in $serverProcs) {
    Write-Host "Stopping dev server PID $($proc.ProcessId)"
    Stop-Process -Id $proc.ProcessId -Force -ErrorAction SilentlyContinue
  }
  Start-Sleep -Seconds 2
} else {
  Write-Host "No server.ts node process found (nothing to stop)."
}

Write-Host "Starting npm run dev ..."
npm run dev
