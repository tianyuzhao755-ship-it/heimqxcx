/**
 * 用用户真实链接做端到端检测：verify + 前端关键取 token + 模拟 fill 依赖
 * node scripts/test-user-edit-link.js
 */
require('../load-env');

const assert = require('assert');
const http = require('http');
const fs = require('fs');
const path = require('path');

const USER_URL =
  'http://localhost:8080/member-register.html?edit=1&editToken=TVEyMDI2MDcxOUZGMDEwMTVFfDE3ODQ3OTA4NTF8Z1pyaWhWSGJRcWN2SnVOM2VYR0d6anctdTBhQnBjZGdReklpWHB5Z2VfYw';

function httpGet(port, reqPath, headers = {}) {
  return new Promise((resolve, reject) => {
    http
      .get({ hostname: '127.0.0.1', port, path: reqPath, headers, timeout: 12000 }, (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const buf = Buffer.concat(chunks);
          const text = buf.toString('utf8');
          let json = null;
          try {
            json = JSON.parse(text);
          } catch (_) {}
          resolve({ status: res.statusCode, headers: res.headers, text, json, buf });
        });
      })
      .on('error', reject);
  });
}

function extractEditTokenFromUrl(url) {
  const u = new URL(url);
  // 前端同样逻辑
  let editToken = String(u.searchParams.get('editToken') || '').trim();
  if (!editToken) {
    const raw = u.search || '';
    const m = raw.match(/[?&]editToken=([^&]*)/);
    if (m) editToken = decodeURIComponent(m[1].replace(/\+/g, '%20')).trim();
  }
  editToken = editToken.replace(/ /g, '+');
  return { edit: u.searchParams.get('edit'), editToken };
}

async function main() {
  console.log('[user-edit] parse url');
  const parsed = extractEditTokenFromUrl(USER_URL);
  assert.strictEqual(parsed.edit, '1');
  assert.ok(parsed.editToken.length > 40, 'token too short');
  console.log('[user-edit] token len', parsed.editToken.length);

  const profileEditToken = require('../profile-edit-token');
  const resolved = profileEditToken.resolve(parsed.editToken);
  console.log('[user-edit] resolve', resolved);
  assert.ok(resolved, 'token must resolve with current JWT secret');
  assert.strictEqual(resolved.memberId, 'MQ20260719FF01015E');

  // 前端 MemberAPI.verifyProfileEdit 的编码方式
  const qs = new URLSearchParams({ editToken: parsed.editToken }).toString();
  console.log('[user-edit] qs', qs.slice(0, 80) + '...');

  for (const port of [3457, 8080]) {
    const r = await httpGet(port, `/api/members/profile-edit/verify?${qs}`);
    console.log(`[user-edit] port ${port} status`, r.status, 'ok', r.json?.ok, 'err', r.json?.error);
    assert.strictEqual(r.status, 200, `port ${port} verify failed: ${r.text.slice(0, 200)}`);
    assert.strictEqual(r.json.ok, true);
    assert.strictEqual(r.json.member.memberId, resolved.memberId);
    assert.ok(Array.isArray(r.json.photos));
  }

  // 页面脚本是否可加载且含校验入口
  const page = await httpGet(8080, '/member-register.html');
  assert.strictEqual(page.status, 200);
  assert.ok(!page.text.includes('\uFFFD'), 'html must not be mojibake');
  const jsRef = (page.text.match(/member-register\.js\?v=[^"]+/) || [])[0];
  const apiRef = (page.text.match(/member-api\.js\?v=[^"]+/) || [])[0];
  console.log('[user-edit] script refs', { jsRef, apiRef });
  assert.ok(jsRef, 'register js missing');
  assert.ok(apiRef, 'api js missing');

  const regJs = await httpGet(8080, `/${jsRef}`);
  const apiJs = await httpGet(8080, `/${apiRef}`);
  assert.strictEqual(regJs.status, 200);
  assert.strictEqual(apiJs.status, 200);
  assert.ok(regJs.text.includes('tryEditFromUrl'), 'served register.js missing tryEditFromUrl');
  assert.ok(apiJs.text.includes('verifyProfileEdit'), 'served member-api.js missing verifyProfileEdit');
  assert.ok(apiJs.text.includes('/api/members/profile-edit/verify'), 'verify path missing');

  // 模拟浏览器：用 fetch 语义再打一次（通过 8080）
  const browserLike = await httpGet(
    8080,
    `/api/members/profile-edit/verify?${qs}`,
    { Accept: 'application/json', Origin: 'http://localhost:8080', Referer: USER_URL }
  );
  assert.strictEqual(browserLike.status, 200);
  assert.strictEqual(browserLike.json.ok, true);

  console.log('[user-edit] OK', resolved.memberId, browserLike.json.member?.profile?.name);
}

main().catch((e) => {
  console.error('[user-edit] FAIL', e);
  process.exit(1);
});
