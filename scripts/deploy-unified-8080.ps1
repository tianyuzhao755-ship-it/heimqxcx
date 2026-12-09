# Unified 8080: Docker nginx 静态页 + /api 反代宿主机 backend :3457
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$frontendContainer = if ($env:MEIQIU_FRONTEND_CONTAINER) { $env:MEIQIU_FRONTEND_CONTAINER } else { "meiqiu-frontend" }
$backendPort = if ($env:BACKEND_PORT) { $env:BACKEND_PORT } else { "3457" }
$nginxConf = Join-Path $root "public\nginx.conf"

Write-Host "[1/3] Sync nginx to $frontendContainer (api -> host:$backendPort)"
docker cp "$nginxConf" "${frontendContainer}:/etc/nginx/conf.d/default.conf"
docker exec $frontendContainer nginx -t
if ($LASTEXITCODE -ne 0) { throw "nginx -t failed" }
docker exec $frontendContainer nginx -s reload

Write-Host "[2/3] Stop hey煤球 server.ts dev processes (避免与 8080 冲突)"
Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
  Where-Object { $_.CommandLine -match 'server\.ts' } |
  ForEach-Object {
    Write-Host "  stop PID $($_.ProcessId)"
    Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue
  }
Start-Sleep -Seconds 2

Write-Host "[3/3] Verify 8080 endpoints"
@(
  "http://127.0.0.1:${backendPort}/health",
  "http://127.0.0.1:8080/api/health",
  "http://127.0.0.1:8080/api/auth/config",
  "http://localhost:8080/api/health"
) | ForEach-Object {
  $r = curl.exe --noproxy "*" -s -w " HTTP:%{http_code}" $_
  Write-Host "  $_ -> $r"
}

Write-Host "Done. Public API: http://localhost:8080/api/* -> backend :$backendPort"
