@echo off
chcp 65001 >nul
echo ========================================
echo   嘿煤球 - 启动微信小程序开发环境
echo ========================================

echo.
echo [1/2] 检查后台 API http://localhost:8080/health ...
powershell -NoProfile -Command "try { Invoke-WebRequest -Uri 'http://localhost:8080/health' -UseBasicParsing -TimeoutSec 5 | Out-Null; exit 0 } catch { exit 1 }"
if errorlevel 1 (
  echo 后台未响应。请先启动 http://localhost:8080 上的会员后台服务。
) else (
  echo 后台已运行 http://localhost:8080
)

echo.
echo 小程序 config.js 已指向 http://localhost:8080
echo 开发者工具请勾选「不校验合法域名」
echo.
echo [2/2] 打开微信开发者工具...
for /f "delims=" %%i in ('powershell -NoProfile -Command "$s=New-Object -ComObject WScript.Shell;$l=$s.CreateShortcut([Environment]::GetFolderPath('Desktop')+'\微信开发者工具.lnk');$l.TargetPath"') do set WECHAT_EXE=%%i
if exist "%WECHAT_EXE%" (
  start "" "%WECHAT_EXE%" "%~dp0"
  echo 已打开项目: %~dp0
) else (
  echo 未找到微信开发者工具，请手动导入项目目录:
  echo %~dp0
)

echo.
pause
