/**
 * 真实浏览器验证用户编辑链接（Edge headless + PowerShell CDP）
 * node scripts/test-edit-link-browser.js
 */
const { spawnSync } = require('child_process');
const path = require('path');
const fs = require('fs');

const USER_URL =
  process.env.EDIT_TEST_URL
  || 'http://localhost:8080/member-register.html?edit=1&editToken=TVEyMDI2MDcxOUZGMDEwMTVFfDE3ODQ3OTA4NTF8Z1pyaWhWSGJRcWN2SnVOM2VYR0d6anctdTBhQnBjZGdReklpWHB5Z2VfYw';

const ps1 = path.join(__dirname, '_tmp-edit-browser.ps1');

const lines = [
  "$ErrorActionPreference = 'Stop'",
  "$edgeCandidates = @(",
  "  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',",
  "  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',",
  "  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'",
  ')',
  '$edge = $edgeCandidates | Where-Object { Test-Path $_ } | Select-Object -First 1',
  "if (-not $edge) { throw 'Edge/Chrome not found' }",
  '$port = 9335',
  "$userData = Join-Path $env:TEMP ('mq-edit-browser-' + [guid]::NewGuid().ToString('N'))",
  'New-Item -ItemType Directory -Force -Path $userData | Out-Null',
  `$url = '${USER_URL.replace(/'/g, "''")}'`,
  'Get-Process msedge,chrome -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue',
  'Start-Sleep -Milliseconds 800',
  '$proc = Start-Process -FilePath $edge -PassThru -ArgumentList @(',
  "  '--headless=new',",
  "  '--disable-gpu',",
  "  \"--remote-debugging-port=$port\",",
  "  \"--user-data-dir=$userData\",",
  "  '--no-first-run',",
  "  '--no-default-browser-check',",
  '  $url',
  ')',
  '$tabs = $null',
  'for ($i = 0; $i -lt 50; $i++) {',
  '  try {',
  '    $tabs = Invoke-RestMethod -Uri "http://127.0.0.1:$port/json" -TimeoutSec 2',
  '    if ($tabs) { break }',
  '  } catch {}',
  '  Start-Sleep -Milliseconds 200',
  '}',
  "if (-not $tabs) { throw 'CDP not ready' }",
  'Start-Sleep -Seconds 4',
  '$tabs = Invoke-RestMethod -Uri "http://127.0.0.1:$port/json" -TimeoutSec 3',
  "$tab = $tabs | Where-Object { $_.url -like '*member-register*' } | Select-Object -First 1",
  'if (-not $tab) { $tab = $tabs | Select-Object -First 1 }',
  'Write-Host "TAB $($tab.url)"',
  '$ws = New-Object System.Net.WebSockets.ClientWebSocket',
  '$ct = [Threading.CancellationToken]::None',
  '$ws.ConnectAsync([Uri]$tab.webSocketDebuggerUrl, $ct).Wait()',
  'function Send-Cdp($id, $method, $params) {',
  '  $payload = @{ id = $id; method = $method; params = $params } | ConvertTo-Json -Compress -Depth 10',
  '  $bytes = [Text.Encoding]::UTF8.GetBytes($payload)',
  '  $seg = New-Object ArraySegment[byte] -ArgumentList @(,$bytes)',
  '  $ws.SendAsync($seg, [Net.WebSockets.WebSocketMessageType]::Text, $true, $ct).Wait()',
  '}',
  'function Recv-Cdp($expectId) {',
  '  $buffer = New-Object byte[] (1024 * 256)',
  '  $ms = New-Object IO.MemoryStream',
  '  $deadline = [datetime]::UtcNow.AddSeconds(20)',
  '  while ([datetime]::UtcNow -lt $deadline) {',
  '    $seg = New-Object ArraySegment[byte] -ArgumentList @(,$buffer)',
  '    $result = $ws.ReceiveAsync($seg, $ct).Result',
  '    $ms.Write($buffer, 0, $result.Count)',
  '    if ($result.EndOfMessage) {',
  '      $text = [Text.Encoding]::UTF8.GetString($ms.ToArray())',
  '      $ms.SetLength(0)',
  '      $obj = $text | ConvertFrom-Json',
  '      if ($obj.id -eq $expectId) { return $obj }',
  '    }',
  '  }',
  "  throw ('CDP timeout id=' + $expectId)",
  '}',
  "Send-Cdp 1 'Runtime.enable' @{}",
  '[void](Recv-Cdp 1)',
  // Keep JS expression ASCII-only for banner check: look for non-empty banner display
  "$expr = @'",
  '(() => {',
  "  const err = document.getElementById('formError');",
  "  const banner = document.getElementById('eventLinkBanner');",
  "  const name = document.getElementById('name');",
  "  const errText = err ? String(err.textContent || '').trim() : '';",
  '  return JSON.stringify({',
  '    formError: errText || null,',
  "    banner: banner ? String(banner.innerText || '').trim() : null,",
  "    nameVal: name ? String(name.value || '').trim() : null,",
  '    hasVerify: !!(window.MemberAPI && MemberAPI.verifyProfileEdit),',
  "    bannerShown: !!(banner && getComputedStyle(banner).display !== 'none' && String(banner.innerText||'').trim()),",
  "    formErrorBad: !!(errText && (errText.indexOf('\\u65e0\\u6548') >= 0 || /EDIT_LINK|expired|Ctrl\\+F5/i.test(errText)))",
  '  });',
  '})()',
  "'@",
  "Send-Cdp 2 'Runtime.evaluate' @{ expression = $expr; returnByValue = $true; awaitPromise = $true }",
  '$resp = Recv-Cdp 2',
  '$val = $resp.result.result.value',
  'Write-Host "STATE $val"',
  "try { $ws.CloseAsync([Net.WebSockets.WebSocketCloseStatus]::NormalClosure, 'done', $ct).Wait() } catch {}",
  'try { Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue } catch {}',
  'Get-Process msedge,chrome -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue',
  'try { Remove-Item -Recurse -Force $userData -ErrorAction SilentlyContinue } catch {}',
  '$obj = $val | ConvertFrom-Json',
  "if (-not $obj.hasVerify) { throw 'verifyProfileEdit missing' }",
  "if ($obj.formErrorBad) { throw ('formError=' + $obj.formError) }",
  "if (-not $obj.nameVal) { throw 'name not filled' }",
  "if (-not $obj.bannerShown) { throw 'edit banner missing' }",
  'Write-Host ("OK " + $obj.nameVal)',
];

fs.writeFileSync(ps1, lines.join('\n'), 'utf8');
const r = spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ps1], {
  encoding: 'utf8',
  timeout: 90000,
});
process.stdout.write(r.stdout || '');
process.stderr.write(r.stderr || '');
try { fs.unlinkSync(ps1); } catch (_) {}
if (r.status !== 0) {
  console.error('[browser-edit] FAIL exit', r.status);
  process.exit(r.status || 1);
}
console.log('[browser-edit] OK');
