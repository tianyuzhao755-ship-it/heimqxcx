/**
 * 将现有会员统一同步为「体验会员」等级预设（90 天 · 3 次派对）。
 * 用法: node backend/sync-members-trial-tier.js
 */
const fs = require('fs');
const path = require('path');

function loadDotEnv(filePath) {
  if (!fs.existsSync(filePath)) return;
  let raw = fs.readFileSync(filePath, 'utf8');
  if (raw.charCodeAt(0) === 0xfeff) raw = raw.slice(1);
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const idx = trimmed.indexOf('=');
    if (idx < 1) continue;
    const key = trimmed.slice(0, idx).trim();
    if (process.env[key] != null) continue;
    let val = trimmed.slice(idx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    process.env[key] = val;
  }
}

loadDotEnv(path.join(__dirname, '..', '.env'));
loadDotEnv(path.join(__dirname, '..', '.env.native'));

const db = require('./db');
const members = require('./members');

async function main() {
  console.log('连接数据库…');
  await db.waitForDb(10);
  const tierName = '体验会员';
  const days = 90;
  const quota = 3;

  console.log(`同步为 ${tierName}（${days} 天 · ${quota} 次派对）…`);
  const { rowCount } = await db.query(
    `UPDATE members SET
       tier = $1,
       expires_at = (
         COALESCE(registered_at, NOW())
         + make_interval(days => $2::int)
       ),
       status = CASE
         WHEN (COALESCE(registered_at, NOW()) + make_interval(days => $2::int)) < NOW()
           THEN 'expired'
         ELSE 'active'
       END,
       meta = jsonb_set(
         jsonb_set(
           COALESCE(meta, '{}'::jsonb),
           '{dateQuotaTotal}',
           to_jsonb($3::int),
           true
         ),
         '{dateQuotaUsed}',
         to_jsonb(LEAST(
           GREATEST(COALESCE(NULLIF(meta->>'dateQuotaUsed', '')::int, 0), 0),
           $3::int
         )),
         true
       )`,
    [tierName, days, quota],
  );

  if (typeof members.invalidateMembersCache === 'function') {
    members.invalidateMembersCache();
  }
  console.log(`已同步 ${rowCount ?? 0} 名会员`);
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
