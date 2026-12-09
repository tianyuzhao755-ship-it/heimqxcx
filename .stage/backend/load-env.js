/**
 * 启动时加载项目根目录 .env / .env.production（不覆盖已注入的环境变量）
 */
const fs = require('fs');
const path = require('path');

function parseEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  let raw = fs.readFileSync(filePath, 'utf8');
  if (raw.charCodeAt(0) === 0xfeff) raw = raw.slice(1);
  for (const lineRaw of raw.split(/\r?\n/)) {
    const line = lineRaw.trim();
    if (!line || line.startsWith('#')) continue;
    const idx = line.indexOf('=');
    if (idx < 1) continue;
    const key = line.slice(0, idx).trim();
    let val = line.slice(idx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"'))
      || (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (key && process.env[key] == null) {
      process.env[key] = val;
    }
  }
}

const root = path.join(__dirname, '..');
parseEnvFile(path.join(root, '.env'));
parseEnvFile(path.join(__dirname, '.env'));
// 本地联调：复用嘿煤球仓库支付相关环境变量
parseEnvFile(path.join('D:', 'cursor开发', '项目5', '小程序开发', '嘿煤球', '.env'));
// 仅生产环境叠加 .env.production，避免本地开发被 heimq / ADMIN_PASSWORD 覆盖
if (process.env.NODE_ENV === 'production') {
  parseEnvFile(path.join(root, '.env.production'));
}
