param(
    [ValidateSet('open', 'preview', 'islogin', 'help')]
    [string]$Action = 'help'
)

$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$cliPath = $env:WECHAT_DEVTOOLS_CLI

if ($cliPath -and -not (Test-Path -LiteralPath $cliPath -PathType Leaf)) {
    Write-Error 'WECHAT_DEVTOOLS_CLI must point to the installed cli.bat.'
}

if (-not $cliPath) {
    $uninstallPaths = @(
        'HKCU:/SOFTWARE/Microsoft/Windows/CurrentVersion/Uninstall/*'
        'HKLM:/SOFTWARE/Microsoft/Windows/CurrentVersion/Uninstall/*'
        'HKLM:/SOFTWARE/WOW6432Node/Microsoft/Windows/CurrentVersion/Uninstall/*'
    )
    $installations = Get-ItemProperty -Path $uninstallPaths -ErrorAction SilentlyContinue |
        Where-Object { $_.DisplayName -match 'WeChat DevTools|\u5fae\u4fe1(Web)?\u5f00\u53d1\u8005\u5de5\u5177' }
    foreach ($installation in $installations) {
        $directory = $installation.InstallLocation
        if (-not $directory -and $installation.DisplayIcon) {
            $iconPath = ($installation.DisplayIcon -replace ',\s*-?\d+$', '').Trim('"')
            $directory = Split-Path -Parent $iconPath
        }
        if (-not $directory) { continue }

        $candidate = Join-Path $directory 'cli.bat'
        if (Test-Path -LiteralPath $candidate -PathType Leaf) {
            $cliPath = $candidate
            break
        }
    }
}

if (-not $cliPath) {
    Write-Error 'WeChat DevTools CLI was not found. Set WECHAT_DEVTOOLS_CLI to its cli.bat path.'
}

switch ($Action) {
    'help' { & $cliPath --help }
    'islogin' { & $cliPath islogin }
    'open' { & $cliPath open --project $projectRoot }
    'preview' { & $cliPath preview --project $projectRoot }
}
exit $LASTEXITCODE
