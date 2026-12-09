<#
.SYNOPSIS
    一键开关「煤球派对临时功能」。

.DESCRIPTION
    管理两项临时功能（恢复时只需跑一次 -Mode Disable 即可完全还原）：

      1) 临时关闭煤球派对时间限制
         - 小程序：miniprogram/utils/config.js  → TEMP_RELAX_MATCH_TIME
         - 后端  ：.env                        → TUESDAY_MATCH_RELAX_TIME=1

      2) 临时改为「只要有手机号就能登录账号」
         - 小程序：miniprogram/utils/config.js  → TEMP_PHONE_ONLY_LOGIN

    后端开关刻意使用 TUESDAY_MATCH_RELAX_TIME（而不是 TUESDAY_MATCH_TEST_MODE），
    这样放开时间限制的同时不会暴露 /api/manage/tuesday-match/reset-feedbacks
    等破坏性测试接口（后者会删除真实反馈）。

.PARAMETER Mode
    Enable  = 打开两项临时功能（默认）
    Disable = 一键恢复原状
    Status  = 只查看当前状态，不修改

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File scripts\temp-feature.ps1 -Mode Disable
#>
param(
    [ValidateSet('Enable', 'Disable', 'Status')]
    [string]$Mode = 'Enable',

    # 只改小程序开关（不动后端 .env）
    [switch]$MiniProgramOnly,

    # 只改后端 .env（不动小程序）
    [switch]$BackendOnly
)

$ErrorActionPreference = 'Stop'

function Write-Step([string]$Msg) { Write-Host "`n>> $Msg" -ForegroundColor Cyan }
function Write-Ok([string]$Msg)   { Write-Host "   OK  $Msg" -ForegroundColor Green }
function Write-Warn([string]$Msg) { Write-Host "   !   $Msg" -ForegroundColor Yellow }
function Write-Err([string]$Msg)  { Write-Host "   ERR $Msg" -ForegroundColor Red }

$RepoRoot = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $RepoRoot

# 后端源码仓库（真正部署到生产服务器的 backend 所在处）
$BackendRepo = 'D:\dp开发\心动互选匹配'

$MiniprogramConfig = Join-Path $RepoRoot 'miniprogram\utils\config.js'

# 需要维护的 .env 列表
$EnvFiles = @(
    (Join-Path $RepoRoot '.env'),
    (Join-Path $BackendRepo '.env')
)

function Get-MpFlag([string]$Name) {
    if (-not (Test-Path -LiteralPath $MiniprogramConfig)) { return $null }
    $m = Select-String -Path $MiniprogramConfig -Pattern ("const\s+" + [regex]::Escape($Name) + "\s*=\s*(true|false)\s*;") |
        Select-Object -First 1
    if (-not $m) { return $null }
    if ($m.Matches[0].Groups[1].Value -eq 'true') { return $true }
    return $false
}

function Set-MpFlag([string]$Name, [bool]$Value) {
    if (-not (Test-Path -LiteralPath $MiniprogramConfig)) { return $false }
    $text = [System.IO.File]::ReadAllText($MiniprogramConfig)
    $pattern = "const\s+" + [regex]::Escape($Name) + "\s*=\s*(true|false)\s*;"
    if (-not [regex]::IsMatch($text, $pattern)) {
        Write-Warn "小程序 config.js 里找不到 $Name，未修改"
        return $false
    }
    $replacement = "const $Name = $(if ($Value) { 'true' } else { 'false' });"
    $new = [regex]::Replace($text, $pattern, $replacement, 1)
    if ($new -ne $text) {
        [System.IO.File]::WriteAllText($MiniprogramConfig, $new, (New-Object System.Text.UTF8Encoding($false)))
    }
    return $true
}

function Get-EnvFlag([string]$Path, [string]$Name) {
    if (-not (Test-Path -LiteralPath $Path)) { return $null }
    $line = Select-String -Path $Path -Pattern ("^\s*" + [regex]::Escape($Name) + "\s*=") |
        Select-Object -First 1
    if (-not $line) { return $null }
    $val = ($line.Line -split '=', 2)[1].Trim()
    return ($val -eq '1')
}

function Set-EnvFlag([string]$Path, [string]$Name, [bool]$Value) {
    if (-not (Test-Path -LiteralPath $Path)) { return $false }
    $text = [System.IO.File]::ReadAllText($Path)
    $v = if ($Value) { '1' } else { '0' }
    $pattern = "(?m)^[ \t]*" + [regex]::Escape($Name) + "[ \t]*=.*$"
    if ([regex]::IsMatch($text, $pattern)) {
        $new = [regex]::Replace($text, $pattern, "$Name=$v", 1)
    } else {
        # 追加到文件末尾（前面留一个空行）
        $new = $text.TrimEnd() + "`r`n$Name=$v`r`n"
    }
    [System.IO.File]::WriteAllText($Path, $new, (New-Object System.Text.UTF8Encoding($false)))
    return $true
}

# ---------------------------------------------------------------- 状态输出
function Show-Status {
    Write-Host ""
    Write-Host " 当前临时功能状态 " -ForegroundColor Yellow
    Write-Host " ----------------------------------------"
    $relax = Get-MpFlag 'TEMP_RELAX_MATCH_TIME'
    $phone = Get-MpFlag 'TEMP_PHONE_ONLY_LOGIN'
    Write-Host ("  小程序 TEMP_RELAX_MATCH_TIME : {0}" -f $(if ($null -eq $relax) { '未找到' } elseif ($relax) { 'ON  （时间限制已关闭）' } else { 'OFF' }))
    Write-Host ("  小程序 TEMP_PHONE_ONLY_LOGIN : {0}" -f $(if ($null -eq $phone) { '未找到' } elseif ($phone) { 'ON  （仅手机号可登录）' } else { 'OFF' }))
    foreach ($f in $EnvFiles) {
        if (Test-Path -LiteralPath $f) {
            $v = Get-EnvFlag $f 'TUESDAY_MATCH_RELAX_TIME'
            Write-Host ("  后端 {0} : {1}" -f $f, $(if ($null -eq $v) { '未设置' } elseif ($v) { 'ON' } else { 'OFF' }))
        }
    }
    Write-Host ""
}

if ($Mode -eq 'Status') {
    Show-Status
    exit 0
}

$on = ($Mode -eq 'Enable')

Write-Host ""
Write-Host (" 煤球派对临时功能 —— {0}" -f $(if ($on) { '开启临时功能' } else { '一键恢复原状' })) -ForegroundColor Yellow
Write-Host ""

# ---------------------------------------------------------------- 小程序开关
if (-not $BackendOnly) {
    Write-Step '小程序（miniprogram/utils/config.js）'
    if (Set-MpFlag 'TEMP_RELAX_MATCH_TIME' $on) {
        Write-Ok ("TEMP_RELAX_MATCH_TIME = {0}" -f $(if ($on) { 'true' } else { 'false' }))
    }
    if (Set-MpFlag 'TEMP_PHONE_ONLY_LOGIN' $on) {
        Write-Ok ("TEMP_PHONE_ONLY_LOGIN = {0}" -f $(if ($on) { 'true' } else { 'false' }))
    }
}

# ---------------------------------------------------------------- 后端 .env
if (-not $MiniProgramOnly) {
    Write-Step '后端环境变量（.env）'
    foreach ($f in $EnvFiles) {
        if (-not (Test-Path -LiteralPath $f)) {
            Write-Warn "找不到 $f，跳过"
            continue
        }
        if (Set-EnvFlag $f 'TUESDAY_MATCH_RELAX_TIME' $on) {
            Write-Ok ("{0} → TUESDAY_MATCH_RELAX_TIME={1}" -f $f, $(if ($on) { '1' } else { '0' }))
        }
    }
}

Show-Status

if ($on) {
    Write-Host " 提醒：" -ForegroundColor Cyan
    Write-Host "   1) 小程序改动需重新编译 / 预览上传才生效。"
    Write-Host "   2) 后端 .env 改动需重启后端进程才生效（生产机：C:\www\heimq\backend）。"
    Write-Host "   3) 生产服务器上的 .env 需手动同步为 TUESDAY_MATCH_RELAX_TIME=1 并重启后端。" -ForegroundColor Gray
    Write-Host ""
} else {
    Write-Host " 提醒：后端 .env 改动需重启后端进程后才会恢复原有时段限制。" -ForegroundColor Cyan
    Write-Host ""
}
