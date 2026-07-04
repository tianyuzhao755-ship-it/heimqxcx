# 从「心动互选匹配」同步管理后台前端 + 完整 PostgreSQL 后台到本仓库
$ErrorActionPreference = "Stop"
$root = Split-Path $PSScriptRoot -Parent
$src4 = "D:\cursor开发\项目4\心动互选匹配"

if (-not (Test-Path -LiteralPath $src4)) {
  throw "未找到心动互选项目: $src4"
}

Write-Host ">> 同步 heartpick-backend" -ForegroundColor Cyan
robocopy "$src4\docker-export\pack\backend" "$root\heartpick-backend" /E /XD node_modules /NFL /NDL /NJH /NJS /nc /ns /np | Out-Null
if ($LASTEXITCODE -ge 8) { throw "backend 同步失败" }

Write-Host ">> 同步管理前端 mvp -> public" -ForegroundColor Cyan
robocopy "$src4\mvp" "$root\public" /E /XD node_modules /XF social-activity-admin.html social-activity-admin.js /NFL /NDL /NJH /NJS /nc /ns /np | Out-Null
if ($LASTEXITCODE -ge 8) { throw "frontend 同步失败" }

Write-Host ">> 同步会员资料 server/data" -ForegroundColor Cyan
$dataSrc = Join-Path $src4 "server\data"
$dataDst = Join-Path $root "server\data"
if (Test-Path -LiteralPath $dataSrc) {
  New-Item -ItemType Directory -Force -Path $dataDst | Out-Null
  foreach ($f in @('members.json', 'member_config.json', 'dates.json')) {
    $srcFile = Join-Path $dataSrc $f
    if (Test-Path -LiteralPath $srcFile) {
      Copy-Item -LiteralPath $srcFile -Destination (Join-Path $dataDst $f) -Force
    }
  }
}

# 挂载模式补丁：作为子应用时不单独 listen
$indexPath = Join-Path $root "heartpick-backend\index.js"
$indexText = Get-Content -LiteralPath $indexPath -Raw -Encoding UTF8
if ($indexText -notmatch 'module\.exports = \{ app, start \}') {
  $indexText = $indexText -replace "app\.listen\(PORT, '0\.0\.0\.0', \(\) => \{", @"
  if (process.env.HEARTPICK_MOUNTED === '1') {
    tuesdayMatchJobs.startTuesdayMatchJobs();
    return;
  }

  app.listen(PORT, '0.0.0.0', () => {
"@
  if ($indexText -notmatch 'module\.exports') {
    $indexText = $indexText.TrimEnd() + @"

module.exports = { app, start };

if (require.main === module) {
  start().catch((e) => {
    console.error('启动失败:', e);
    process.exit(1);
  });
}
"@
  }
  Set-Content -LiteralPath $indexPath -Value $indexText -Encoding UTF8 -NoNewline
  Write-Host ">> 已应用 heartpick-backend 挂载补丁" -ForegroundColor Yellow
}

Write-Host ">> 完成。请在本目录执行: npm install && npm run dev" -ForegroundColor Green
