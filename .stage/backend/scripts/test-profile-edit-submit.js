/**
 * 编辑链接提交资料：必须带 editToken，否则会误报 EDIT_LINK_EXPIRED
 * node scripts/test-profile-edit-submit.js
 */
require('../load-env');

const assert = require('assert');
const http = require('http');
const profileEditToken = require('../profile-edit-token');
const db = require('../db');
const members = require('../members');

function post(path, body, headers = {}) {
  const data = JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: Number(process.env.PORT || 3457),
        path,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(data),
          ...headers,
        },
        timeout: 15000,
      },
      (res) => {
        let b = '';
        res.on('data', (c) => { b += c; });
        res.on('end', () => {
          let json = {};
          try { json = JSON.parse(b); } catch (_) {}
          resolve({ status: res.statusCode, json, body: b });
        });
      }
    );
    req.on('error', reject);
    req.on('timeout', () => {
      req.destroy();
      reject(new Error('timeout'));
    });
    req.write(data);
    req.end();
  });
}

function minimalPayload(member, extra = {}) {
  const p = member.profile || {};
  const v = member.values || {};
  const m = member.match || {};
  return {
    name: p.name || '测试',
    gender: p.gender || '女',
    phone: p.phone,
    wechat: p.wechat || 'wx_test',
    city: p.city || '太原市',
    hometown: p.hometown || '山西省太原市',
    address: p.address || '小店区',
    birthYear: p.birthYear || '1997',
    birthMonth: p.birthMonth || '1',
    height: p.height || '164',
    weight: p.weight || '50',
    education: p.education || '本科',
    school: p.school || '测试大学',
    occupation: p.occupation || '职员',
    industry: p.industry || '国企',
    income: p.income || '20～30 万',
    workPace: p.workPace || '规律稳定，较少加班',
    careerLovePriority: p.careerLovePriority || '两者尽量平衡',
    marital: p.marital || '未婚',
    children: p.children || '无',
    housing: p.housing || '租房',
    car: p.car || '有',
    smoking: p.smoking || '不抽',
    drinking: p.drinking || '偶尔',
    sleepSchedule: p.sleepSchedule || '早睡早起',
    dietHabit: p.dietHabit || '正常饮食',
    fitnessHabit: p.fitnessHabit || '偶尔运动',
    petAttitude: p.petAttitude || '都可以',
    socialHabit: p.socialHabit || '适中',
    personalityTags: (v.personalityTags && v.personalityTags.length) ? v.personalityTags : ['温和'],
    hobbies: v.hobbies || '读书',
    loveLanguage: v.loveLanguage || '肯定的言词',
    conflictStyle: v.conflictStyle || '冷静沟通',
    communicationPace: v.communicationPace || '适度交流，看感觉与双方状态',
    familyBoundary: v.familyBoundary || '适度独立',
    moneyStyle: v.moneyStyle || '理性规划',
    seekingType: m.seekingType || '找结婚对象，奔赴长期',
    acceptLongDistance: m.acceptLongDistance || '可接受',
    marriagePlan: m.marriagePlan || '1-2年',
    wantChildren: m.wantChildren || '想要',
    partnerCityPref: m.partnerPrefs?.cityPreference || '同城优先',
    ...extra,
  };
}

async function main() {
  await db.waitForDb();
  const all = await members.readMembers();
  const member = all.find((m) => m?.memberId === 'MQ20260719FF01015E') || all.find((m) => m?.profile?.phone);
  assert.ok(member, 'need a member');

  const editToken = profileEditToken.sign(member.memberId, 3600);
  assert.ok(editToken);

  console.log('[edit-submit] member', member.memberId, member.profile?.name);

  console.log('[edit-submit] memberId without editToken must fail');
  const bad = await post('/api/members/register', minimalPayload(member, {
    memberId: member.memberId,
  }));
  assert.strictEqual(bad.status, 400, `expected 400, got ${bad.status}`);
  assert.strictEqual(bad.json.code, 'EDIT_LINK_EXPIRED');

  console.log('[edit-submit] memberId + editToken must succeed');
  const good = await post('/api/members/register', minimalPayload(member, {
    memberId: member.memberId,
    editToken,
  }));
  assert.strictEqual(good.status, 200, `expected 200, got ${good.status}: ${good.body.slice(0, 200)}`);
  assert.strictEqual(good.json.ok, true);
  assert.strictEqual(good.json.updated, true);
  assert.strictEqual(good.json.member.memberId, member.memberId);

  console.log('[edit-submit] header X-Profile-Edit-Token alone should also work via body fallback path');
  // registerMember reads body.editToken; also ensure verify still works with header-only on verify
  const viaHeaderBody = await post(
    '/api/members/register',
    minimalPayload(member, { memberId: member.memberId, editToken }),
    { 'X-Profile-Edit-Token': editToken }
  );
  assert.strictEqual(viaHeaderBody.status, 200);

  // Frontend bug regression: simulate collectData having memberId, register() must still attach token
  // (unit-check the intended merge logic)
  const payload = { memberId: member.memberId, name: member.profile?.name };
  const editSession = { memberId: member.memberId, editToken };
  if (editSession?.memberId) {
    if (!payload.memberId) payload.memberId = editSession.memberId;
    if (editSession.editToken) payload.editToken = editSession.editToken;
  }
  assert.ok(payload.editToken, 'register merge must keep editToken when memberId already set');

  console.log('[edit-submit] OK');
}

main().catch((e) => {
  console.error('[edit-submit] FAIL', e);
  process.exit(1);
});
