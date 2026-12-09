/**
 * 会员列表加载性能测试 — 直接调用业务层 + HTTP 压测
 * 用法: node backend/scripts/test-list-perf.js
 */
require('../load-env');

const http = require('http');

const BASE = process.env.PERF_BASE_URL || 'http://127.0.0.1:3457';
const PIN = process.env.ADMIN_PIN || process.env.PERF_ADMIN_PIN || '8089';
const ROUNDS = Math.max(3, parseInt(process.env.PERF_ROUNDS, 10) || 5);

function httpGet(path, headers = {}) {
  return new Promise((resolve, reject) => {
    const url = path.startsWith('http') ? new URL(path) : new URL(path, BASE);
    const t0 = process.hrtime.bigint();
    const req = http.get(url, { headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const ms = Number(process.hrtime.bigint() - t0) / 1e6;
        resolve({
          status: res.statusCode,
          ms,
          bytes: Buffer.concat(chunks).length,
        });
      });
    });
    req.on('error', reject);
    req.setTimeout(30000, () => {
      req.destroy(new Error('timeout'));
    });
  });
}

async function benchHttp(label, path, headers) {
  const samples = [];
  for (let i = 0; i < ROUNDS; i++) {
    const r = await httpGet(path, headers);
    samples.push(r);
    if (r.status >= 400) {
      console.error(`  [${label}] round ${i + 1} HTTP ${r.status}`);
    }
  }
  const ok = samples.filter((s) => s.status < 400);
  if (!ok.length) return { label, error: `all failed (last ${samples[0]?.status})` };
  const ms = ok.map((s) => s.ms);
  const avg = ms.reduce((a, b) => a + b, 0) / ms.length;
  const min = Math.min(...ms);
  const max = Math.max(...ms);
  return {
    label,
    rounds: ok.length,
    avgMs: Math.round(avg),
    minMs: Math.round(min),
    maxMs: Math.round(max),
    bytes: ok[ok.length - 1].bytes,
  };
}

async function benchDirect(label, fn) {
  const samples = [];
  for (let i = 0; i < ROUNDS; i++) {
    const t0 = process.hrtime.bigint();
    const result = await fn();
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    samples.push({ ms, count: result?.members?.length ?? result?.total ?? 0 });
  }
  const ms = samples.map((s) => s.ms);
  const avg = ms.reduce((a, b) => a + b, 0) / ms.length;
  return {
    label,
    rounds: ROUNDS,
    avgMs: Math.round(avg),
    minMs: Math.round(Math.min(...ms)),
    maxMs: Math.round(Math.max(...ms)),
    count: samples[0].count,
  };
}

function printRow(r) {
  if (r.error) {
    console.log(`  ${r.label}: ERROR — ${r.error}`);
    return;
  }
  const extra = r.bytes != null ? `, ${(r.bytes / 1024).toFixed(1)}KB` : '';
  const count = r.count != null ? `, ${r.count} rows` : '';
  console.log(
    `  ${r.label}: avg ${r.avgMs}ms (min ${r.minMs} / max ${r.maxMs})${count}${extra}`,
  );
}

async function main() {
  console.log(`\n=== 会员列表性能测试 (${ROUNDS} rounds) ===`);
  console.log(`BASE=${BASE}, PIN=${PIN.replace(/./g, '*')}\n`);

  const db = require('../db');
  await db.waitForDb();
  const total = await db.countMembers();
  console.log(`DB members: ${total}\n`);

  const manage = require('../member-manage');
  const mockReq = {
    auth: {
      isAdmin: true,
      adminUser: {
        adminId: 'perf-test',
        username: 'perf',
        role: 'super_admin',
        isFullAccess: true,
        memberScope: 'all',
        permissions: {},
      },
    },
    headers: {},
    protocol: 'http',
    get: () => 'localhost:8080',
  };

  const adminPermissions = require('../admin-permissions');
  mockReq.auth.adminUser.permissions = adminPermissions.roleDefaultPermissionSet('super_admin');

  console.log('--- 直接业务层 (绕过 HTTP) ---');
  printRow(await benchDirect('listMembersEnriched lite', () =>
    manage.listMembersEnriched(mockReq, { page: 1, pageSize: 20, lite: 1 })));
  printRow(await benchDirect('listMembersEnriched full', () =>
    manage.listMembersEnriched(mockReq, { page: 1, pageSize: 20, full: 1 })));

  console.log('\n--- HTTP API (含鉴权中间件) ---');
  const pinHeaders = { 'x-admin-pin': PIN };
  printRow(await benchHttp(
    'GET /api/members?lite=1',
    '/api/members?page=1&pageSize=20&lite=1',
    pinHeaders,
  ));
  printRow(await benchHttp(
    'GET /api/manage/stats',
    '/api/manage/stats',
    pinHeaders,
  ));

  const via8080 = process.env.PERF_TEST_8080 !== '0';
  if (via8080) {
    const r = await benchHttp(
      'GET /api/members via :8080',
      'http://127.0.0.1:8080/api/members?page=1&pageSize=20&lite=1',
      pinHeaders,
    );
    printRow(r);
  }

  console.log('\n--- 验收标准 ---');
  console.log('  目标: lite 列表 avg < 300ms (34条数据)');
  console.log('  若 > 500ms 仍有瓶颈，检查 DB 连接延迟或 Docker 网络\n');

  await db.pool?.end?.();
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
