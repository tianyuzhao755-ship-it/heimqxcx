/**
 * 编辑链接：verify 返回的照片 URL 必须带 access，且 file 接口无需自定义头即可 200
 * 用法: node scripts/test-profile-edit-photos.js
 */
require('../load-env');

const assert = require('assert');
const http = require('http');
const profileEditToken = require('../profile-edit-token');
const db = require('../db');
const members = require('../members');

function get(path, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.get(
      {
        hostname: '127.0.0.1',
        port: Number(process.env.PORT || 3457),
        path,
        headers,
        timeout: 10000,
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const buf = Buffer.concat(chunks);
          let json = {};
          const ctype = String(res.headers['content-type'] || '');
          if (ctype.includes('json')) {
            try { json = JSON.parse(buf.toString('utf8')); } catch (_) {}
          }
          resolve({ status: res.statusCode, headers: res.headers, json, buf, ctype });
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
  await db.waitForDb();
  const all = await members.readMembers();
  const withPhotos = [];
  for (const m of all) {
    if (!m?.memberId) continue;
    const rows = await db.listMemberPhotos(m.memberId);
    if (rows?.length) {
      withPhotos.push({ member: m, photos: rows });
      if (withPhotos.length >= 1) break;
    }
  }
  assert.ok(withPhotos.length, 'need at least one member with photos');

  const { member } = withPhotos[0];
  const editToken = profileEditToken.sign(member.memberId, 3600);
  assert.ok(editToken);

  console.log('[edit-photos] verify', member.memberId, member.profile?.name);
  const verify = await get(
    `/api/members/profile-edit/verify?editToken=${encodeURIComponent(editToken)}`
  );
  assert.strictEqual(verify.status, 200, `verify ${verify.status}`);
  assert.ok(Array.isArray(verify.json.photos) && verify.json.photos.length > 0, 'photos empty');

  const photo = verify.json.photos[0];
  assert.ok(photo.url, 'missing url');
  assert.ok(
    /[?&]access=/.test(photo.url),
    `photo url must include access signature, got: ${photo.url}`
  );
  if (photo.thumbUrl) {
    assert.ok(/[?&]access=/.test(photo.thumbUrl), 'thumbUrl must be signed');
  }

  console.log('[edit-photos] fetch file without auth headers');
  const filePath = photo.url.startsWith('http')
    ? new URL(photo.url).pathname + new URL(photo.url).search
    : photo.url;
  const file = await get(filePath);
  assert.strictEqual(file.status, 200, `file status ${file.status} body=${file.buf.slice(0, 200)}`);
  assert.ok(
    /^image\//i.test(file.ctype) || file.buf.length > 100,
    `expected image, got ${file.ctype} len=${file.buf.length}`
  );

  console.log('[edit-photos] unsigned file must 401 without headers');
  const bare = filePath.replace(/([?&])access=[^&]*/, '$1').replace(/\?&/, '?').replace(/\?$/, '');
  const barePath = bare.includes('/file') ? bare.split('?')[0] : bare;
  const denied = await get(barePath);
  assert.ok(
    denied.status === 401 || denied.status === 403,
    `unsigned should deny, got ${denied.status}`
  );

  console.log('[edit-photos] OK');
}

main().catch((e) => {
  console.error('[edit-photos] FAIL', e);
  process.exit(1);
});
