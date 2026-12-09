/**
 * 编辑链接：签名 / 校验 / HTTP 路由冒烟测试
 * 用法: node scripts/test-profile-edit-link.js
 */
require('../load-env');

const assert = require('assert');
const http = require('http');
const profileEditToken = require('../profile-edit-token');
const db = require('../db');
const members = require('../members');

function get(path) {
  return new Promise((resolve, reject) => {
    const req = http.get(
      {
        hostname: '127.0.0.1',
        port: Number(process.env.PORT || 3457),
        path,
        timeout: 8000,
      },
      (res) => {
        let body = '';
        res.on('data', (c) => { body += c; });
        res.on('end', () => {
          let json = {};
          try { json = JSON.parse(body); } catch (_) {}
          resolve({ status: res.statusCode, json, body });
        });
      }
    );
    req.on('error', reject);
    req.on('timeout', () => {
      req.destroy();
      reject(new Error('timeout'));
    });
  });
}

async function main() {
  console.log('[edit-link] unit: sign/resolve');
  const mid = 'M_EDIT_LINK_TEST';
  const token = profileEditToken.sign(mid, 3600);
  assert.ok(token, 'sign should return token');
  const resolved = profileEditToken.resolve(token);
  assert.ok(resolved, 'resolve should succeed');
  assert.strictEqual(resolved.memberId, mid);
  assert.ok(profileEditToken.verify(token, mid));
  assert.ok(!profileEditToken.verify(token, 'OTHER'));
  assert.ok(!profileEditToken.resolve('bogus'));
  assert.ok(!profileEditToken.resolve(token.slice(0, 10)));

  // space-as-plus resilience (if any + ever appears)
  const withSpaces = token.replace(/-/g, ' ');
  // only meaningful if token had +; still ensure no throw
  profileEditToken.resolve(withSpaces);

  console.log('[edit-link] unit: expired token rejected');
  const expiredPayload = `${mid}|${Math.floor(Date.now() / 1000) - 10}`;
  const crypto = require('crypto');
  const secret = (process.env.JWT_SECRET || process.env.MEMBER_JWT_SECRET || '').trim()
    || 'meiqiu-dev-jwt-secret-change-me';
  const sig = crypto.createHmac('sha256', secret).update(expiredPayload).digest('base64url');
  const expiredTok = Buffer.from(`${expiredPayload}|${sig}`).toString('base64url');
  assert.strictEqual(profileEditToken.resolve(expiredTok), null);

  await db.waitForDb();
  const all = await members.readMembers();
  const real = all.find((m) => m?.memberId && m?.profile?.name);
  assert.ok(real, 'need at least one member in DB');

  const realToken = profileEditToken.sign(real.memberId, 3600);
  assert.ok(realToken);

  console.log('[edit-link] http: verify route must not be captured by :memberId');
  const wrongCatch = await get('/api/members/profile-edit');
  // :memberId=profile-edit may 401/403/404 — must NOT be the verify handler success shape
  assert.notStrictEqual(wrongCatch.json?.ok, true, 'GET /api/members/profile-edit should not be verify');

  const verifyPath = `/api/members/profile-edit/verify?editToken=${encodeURIComponent(realToken)}`;
  const ok = await get(verifyPath);
  console.log('[edit-link] verify status', ok.status, 'member', ok.json?.member?.profile?.name || ok.json?.error);
  assert.strictEqual(ok.status, 200, `verify should 200, got ${ok.status}: ${ok.body}`);
  assert.strictEqual(ok.json.ok, true);
  assert.strictEqual(ok.json.member.memberId, real.memberId);
  assert.ok(ok.json.expiresAt);

  const bad = await get('/api/members/profile-edit/verify?editToken=not-a-token');
  assert.strictEqual(bad.status, 403);
  assert.strictEqual(bad.json.code, 'EDIT_LINK_EXPIRED');

  const mismatch = await get(
    `/api/members/profile-edit/verify?editToken=${encodeURIComponent(realToken)}&memberId=WRONG_ID`
  );
  assert.strictEqual(mismatch.status, 403);

  console.log('[edit-link] OK');
}

main().catch((e) => {
  console.error('[edit-link] FAIL', e);
  process.exit(1);
});
