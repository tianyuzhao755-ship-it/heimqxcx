#!/usr/bin/env node
/**
 * 导出纯数据 SQL（无建表语句），供 pgAdmin / psql 直接执行。
 *
 * 用法：
 *   node backend/export-data-only-sql.js
 *   node backend/export-data-only-sql.js --no-seed   # 仅导出当前库数据，不补 member_config
 */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const db = require('./db');

function loadEnvFile() {
  const envPath = path.join(PROJECT_ROOT, '.env');
  if (!fs.existsSync(envPath) || process.env.DATABASE_URL) return;
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*DATABASE_URL\s*=\s*(.+)\s*$/);
    if (m) {
      process.env.DATABASE_URL = m[1].trim();
      break;
    }
  }
}

const PROJECT_ROOT = path.join(__dirname, '..');
const OUTPUT = path.join(PROJECT_ROOT, 'data', 'meiqiu_data_only.sql');

const HEADER = `-- =============================================================================
-- meiqiu 纯数据导入脚本（无 CREATE TABLE / 无表结构）
-- =============================================================================
-- 使用前请先运行「初始化数据库.bat」或 node backend/migrate.js 完成建表。
-- 本文件会先 TRUNCATE 清空 public 业务表，再插入数据（全量替换，非追加）。
-- 数据内容：300 条山西省测试会员（seed-test-v2-shanxi，太原居多）+ 默认 member_config。
-- 编码：UTF-8。建议在 pgAdmin Query Tool 或 psql -f 中执行。
-- 生成时间：{{GENERATED_AT}}
-- =============================================================================

SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;

BEGIN;

-- 按外键依赖顺序清空（CASCADE 处理 member_photos / event_submissions 等）
TRUNCATE TABLE
  public.event_submissions,
  public.member_photos,
  public.dates,
  public.members,
  public.events,
  public.member_config
RESTART IDENTITY CASCADE;

`;

const FOOTER = `
-- 重置自增序列（event_submissions.id）
SELECT pg_catalog.setval('public.event_submissions_id_seq', 1, false);

COMMIT;

-- 验证（可选，执行后可查看结果）
-- SELECT COUNT(*) AS members FROM public.members;
-- SELECT COUNT(*) AS seed_members FROM public.members WHERE meta->>'seedBatch' = 'seed-test-v2-shanxi';
`;

const DEFAULT_MEMBER_CONFIG_INSERT = `INSERT INTO public.member_config (id, membership_days, default_tier, admin_pin, updated_at, registration_enabled) VALUES (1, 90, '体验会员', '8888', NOW(), true) ON CONFLICT (id) DO NOTHING;
`;

function findPgDump() {
  if (process.env.PG_DUMP && fs.existsSync(process.env.PG_DUMP)) {
    return process.env.PG_DUMP;
  }
  const candidates = [
    'pg_dump',
    'C:\\Program Files\\PostgreSQL\\17\\bin\\pg_dump.exe',
    'C:\\Program Files\\PostgreSQL\\16\\bin\\pg_dump.exe',
    'C:\\Program Files\\PostgreSQL\\15\\bin\\pg_dump.exe',
  ];
  for (const c of candidates) {
    const r = spawnSync(c, ['--version'], { encoding: 'utf8' });
    if (r.status === 0) return c;
  }
  throw new Error('未找到 pg_dump，请设置 PG_DUMP 环境变量或将 PostgreSQL bin 加入 PATH');
}

function parseDatabaseUrl(dbUrl) {
  const url = new URL(dbUrl.replace(/^postgres:\/\//i, 'postgresql://'));
  return {
    host: url.hostname || 'localhost',
    port: url.port || '5432',
    user: decodeURIComponent(url.username || 'root'),
    password: decodeURIComponent(url.password || ''),
    database: decodeURIComponent((url.pathname || '/meiqiu').replace(/^\//, '')),
  };
}

function filterPgDumpDataOnly(raw) {
  const lines = raw.replace(/^\uFEFF/, '').split(/\r?\n/);
  const out = [];
  let sawMemberConfigInsert = false;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith('\\')) continue;
    if (/^SET /i.test(trimmed)) continue;
    if (/^SELECT pg_catalog\.set_config/i.test(trimmed)) continue;
    if (/^--/.test(trimmed) && !/^INSERT INTO/i.test(trimmed)) continue;
    if (/^INSERT INTO public\.member_config/i.test(trimmed)) {
      sawMemberConfigInsert = true;
    }
    if (/^INSERT INTO public\./i.test(trimmed)) {
      out.push(line);
      continue;
    }
  }

  return { insertLines: out, sawMemberConfigInsert };
}

async function ensureMemberConfig() {
  await db.waitForDb();
  await db.initSchema();
  await db.ensureDefaultMemberConfig();
}

async function exportDataOnlySql() {
  const dbUrl = process.env.DATABASE_URL || 'postgresql://root:1q2w3e4r@localhost:5432/meiqiu';
  const pgDump = findPgDump();
  const conn = parseDatabaseUrl(dbUrl);
  const tmpFile = path.join(PROJECT_ROOT, 'data', '_tmp_data_only_raw.sql');

  fs.mkdirSync(path.dirname(OUTPUT), { recursive: true });

  const args = [
    '-h', conn.host,
    '-p', conn.port,
    '-U', conn.user,
    '-d', conn.database,
    '--data-only',
    '--inserts',
    '--column-inserts',
    '--no-owner',
    '--no-acl',
    '--encoding=UTF8',
    '-f', tmpFile,
  ];
  const env = { ...process.env, PGPASSWORD: conn.password };
  const r = spawnSync(pgDump, args, { encoding: 'utf8', env });
  if (r.status !== 0 || !fs.existsSync(tmpFile)) {
    throw new Error(`pg_dump 失败: ${(r.stderr || r.stdout || '').trim()}`);
  }

  const raw = fs.readFileSync(tmpFile, 'utf8');
  const { insertLines, sawMemberConfigInsert } = filterPgDumpDataOnly(raw);

  const memberCount = insertLines.filter((l) => /^INSERT INTO public\.members /i.test(l)).length;
  if (memberCount === 0) {
    throw new Error('导出结果无 members 数据，请先运行 node backend/reset-and-seed.js --no-export 生成测试数据');
  }

  const parts = [
    HEADER.replace('{{GENERATED_AT}}', new Date().toISOString()),
  ];

  if (!sawMemberConfigInsert) {
    parts.push(DEFAULT_MEMBER_CONFIG_INSERT);
  }

  parts.push(insertLines.join('\n'));
  parts.push(FOOTER);

  const sql = parts.join('\n');
  fs.writeFileSync(OUTPUT, sql, 'utf8');

  try { fs.unlinkSync(tmpFile); } catch { /* ignore */ }

  const { rows: stats } = await db.query(`
    SELECT
      COUNT(*)::int AS total,
      COUNT(*) FILTER (WHERE meta->>'seedBatch' = 'seed-test-v2-shanxi')::int AS seed,
      COUNT(*) FILTER (WHERE profile->>'city' = '太原市')::int AS taiyuan
    FROM members
  `);

  return {
    output: OUTPUT,
    memberInserts: memberCount,
    stats: stats[0],
    lineCount: sql.split(/\r?\n/).length,
    sizeBytes: Buffer.byteLength(sql, 'utf8'),
  };
}

async function main() {
  loadEnvFile();
  const skipSeed = process.argv.includes('--no-seed');
  if (!skipSeed) {
    await ensureMemberConfig();
  } else {
    await db.waitForDb();
  }

  const result = await exportDataOnlySql();
  console.log(`[export-data-only] ${result.output}`);
  console.log(`[export-data-only] INSERT members: ${result.memberInserts} 行，文件 ${result.lineCount} 行，${(result.sizeBytes / 1024).toFixed(1)} KB`);
  console.log(`[export-data-only] 库内统计: 总 ${result.stats.total}，seed ${result.stats.seed}，太原 ${result.stats.taiyuan}`);

  await db.pool.end();
}

if (require.main === module) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}

module.exports = { exportDataOnlySql, OUTPUT };
