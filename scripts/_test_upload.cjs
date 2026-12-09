const fs = require('fs');
const path = require('path');
const BASE = 'http://127.0.0.1:3458';

async function login() {
  const res = await fetch(`${BASE}/api/auth/admin/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: 'Admin@8888' }),
  });
  return (await res.json()).token;
}

(async () => {
  const token = await login();
  const now = Date.now();
  const create = await fetch(`${BASE}/api/manage/social-activities`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      title: '上传测试',
      description: '',
      category: '饭搭子',
      startAt: new Date(now - 60000).toISOString(),
      endAt: new Date(now + 3600000).toISOString(),
      status: 'published',
      participationType: 'voting',
      voteConfig: { title: '测试', options: [{ text: 'A' }, { text: 'B' }] },
    }),
  });
  const created = await create.json();
  const id = created.activity.activityId;
  console.log('activity', id);

  const buf = fs.readFileSync(path.join(__dirname, '..', 'miniprogram', 'assets', 'coal-main.jpg'));
  const fd = new FormData();
  fd.append('image', new Blob([buf], { type: 'image/jpeg' }), 'test.jpg');
  const up = await fetch(`${BASE}/api/manage/social-activities/${encodeURIComponent(id)}/album`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: fd,
  });
  const body = await up.json().catch(() => ({}));
  console.log('upload', up.status, body.error || body.photo?.url || body);

  await fetch(`${BASE}/api/manage/social-activities/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
})();
