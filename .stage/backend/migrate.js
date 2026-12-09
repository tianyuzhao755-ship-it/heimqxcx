const fs = require('fs');
const path = require('path');
const db = require('./db');

const DATA_DIR = process.env.DATA_IMPORT_DIR || path.join(__dirname, '..', 'server', 'data');

function readJson(filePath, fallback) {
  if (!fs.existsSync(filePath)) return fallback;
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function parseEventIdFromFilename(name) {
  if (name.endsWith('_config.json')) return name.slice(0, -'_config.json'.length);
  if (name.endsWith('.json') && !['members', 'member_config', 'dates'].includes(name.replace('.json', ''))) {
    return name.replace('.json', '');
  }
  return null;
}

async function importFromJson() {
  const empty = await db.isDbEmpty();
  if (!empty) {
    console.log('[migrate] 数据库已有数据，跳过 JSON 导入');
    return { skipped: true };
  }

  if (!fs.existsSync(DATA_DIR)) {
    console.log('[migrate] 无导入目录:', DATA_DIR);
    await db.ensureDefaultMemberConfig();
    return { skipped: false, imported: false };
  }

  console.log('[migrate] 从', DATA_DIR, '导入数据…');

  const memberConfig = readJson(path.join(DATA_DIR, 'member_config.json'), null);
  if (memberConfig) {
    await db.upsertMemberConfig({
      membershipDays: memberConfig.membershipDays,
      defaultTier: memberConfig.defaultTier,
      adminPin: memberConfig.adminPin || process.env.ADMIN_PIN || '8888',
    });
  } else {
    await db.ensureDefaultMemberConfig();
  }

  const members = readJson(path.join(DATA_DIR, 'members.json'), []);
  if (Array.isArray(members) && members.length) {
    for (const m of members) await db.upsertMember(m);
    console.log('[migrate] 会员', members.length, '条');
  }

  const dates = readJson(path.join(DATA_DIR, 'dates.json'), []);
  if (Array.isArray(dates) && dates.length) {
    for (const d of dates) await db.upsertDate(d);
    console.log('[migrate] 派对', dates.length, '条');
  }

  const files = fs.readdirSync(DATA_DIR).filter((f) => f.endsWith('.json'));
  const eventIds = new Set();

  for (const file of files) {
    if (file === 'members.json' || file === 'member_config.json' || file === 'dates.json') continue;
    if (file.endsWith('_config.json')) {
      const eventId = parseEventIdFromFilename(file);
      if (!eventId) continue;
      const c = readJson(path.join(DATA_DIR, file), null);
      if (!c) continue;
      const status = c.status === 'open' || c.status === 'closed'
        ? c.status
        : (c.active === false ? 'closed' : 'open');
      await db.upsertEventConfig({
        eventId: c.eventId || eventId,
        title: c.title || eventId,
        maxPeople: c.maxPeople,
        maxPick: c.maxPick,
        maleCount: c.maleCount,
        status,
      });
      eventIds.add(eventId);
    }
  }

  for (const file of files) {
    if (file.endsWith('_config.json')) continue;
    if (['members.json', 'member_config.json', 'dates.json'].includes(file)) continue;
    const eventId = parseEventIdFromFilename(file);
    if (!eventId || !eventIds.has(eventId)) {
      const hasCfg = fs.existsSync(path.join(DATA_DIR, `${eventId}_config.json`));
      if (!hasCfg) continue;
    }
    const list = readJson(path.join(DATA_DIR, file), []);
    if (!Array.isArray(list)) continue;
    if (!(await db.hasEventConfig(eventId))) {
      await db.upsertEventConfig({
        eventId,
        title: eventId,
        maxPeople: 24,
        maxPick: 3,
        maleCount: 12,
        status: 'open',
      });
    }
    await db.clearSubmissions(eventId);
    for (const s of list) {
      await db.insertSubmission({
        eventId,
        from: s.from,
        gender: s.gender,
        picks: s.picks || [],
        timestamp: s.timestamp || new Date().toISOString(),
      });
    }
    if (list.length) console.log('[migrate] 活动提交', eventId, list.length, '条');
  }

  console.log('[migrate] 导入完成');
  return { skipped: false, imported: true };
}

/** Backfill member.meta.verifyCount from logs, then drop non-today verification rows. */
async function migrateMemberVerificationProfile() {
  const aggregates = await db.aggregateMemberVerificationStats();
  let backfilled = 0;
  for (const row of aggregates) {
    const member = await db.findMemberById(row.member_id);
    if (!member) continue;
    const fromLog = row.verify_count || 0;
    const existing = Math.max(0, parseInt(member.meta?.verifyCount, 10) || 0);
    const lastFromLog = row.last_verified_at
      ? new Date(row.last_verified_at).toISOString()
      : null;
    const lastExisting = member.meta?.lastVerifiedAt || null;
    const nextCount = Math.max(existing, fromLog);
    const nextLast = !lastExisting || (lastFromLog && lastFromLog > lastExisting)
      ? lastFromLog
      : lastExisting;
    if (nextCount === existing && nextLast === lastExisting) continue;
    member.meta = member.meta || {};
    member.meta.verifyCount = nextCount;
    if (nextLast) member.meta.lastVerifiedAt = nextLast;
    member.meta.updatedAt = new Date().toISOString();
    await db.upsertMember(member);
    backfilled += 1;
  }
  const purged = await db.purgeMemberVerificationsBeforeToday();
  if (backfilled > 0) {
    console.log('[migrate] 已回填会员验码次数', backfilled, '人');
  }
  if (purged > 0) {
    console.log('[migrate] 已清理非今日验码记录', purged, '条');
  }
  return { backfilled, purged };
}

async function main() {
  await db.waitForDb();
  await db.initSchema();
  await importFromJson();
  await migrateMemberVerificationProfile();
  await db.pool.end();
}

if (require.main === module) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}

module.exports = { importFromJson, migrateMemberVerificationProfile };
