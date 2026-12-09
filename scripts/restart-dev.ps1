# 停止 hey煤球 server.ts，避免与本地 8080（心动互选 frontend）冲突。
# 本地管理/API：在「心动互选匹配」运行 启动服务.bat → http://localhost:8080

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
  Write-Host "server.ts stopped."
} else {
  Write-Host "No server.ts node process found."
}

Write-Host "Local admin/API: http://127.0.0.1:8080 (心动互选 frontend -> backend:3457)"
Write-Host "Web shell only:   npm run dev  (do not run while 8080 is in use)"
