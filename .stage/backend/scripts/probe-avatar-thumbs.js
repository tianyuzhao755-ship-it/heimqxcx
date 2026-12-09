require('../load-env');
const http = require('http');

function get(path, headers = {}) {
  return new Promise((resolve, reject) => {
    http.get({ hostname: '127.0.0.1', port: 3457, path, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const buf = Buffer.concat(chunks);
        resolve({ status: res.statusCode, type: res.headers['content-type'], size: buf.length, body: buf });
      });
    }).on('error', reject);
  });
}

(async () => {
  const list = await get('/api/members?lite=1&page=1&pageSize=3', { 'x-admin-pin': '8089' });
  const json = JSON.parse(list.body.toString('utf8'));
  for (const m of json.members || []) {
    const thumb = m.avatar?.thumbUrl;
    const url = m.avatar?.url;
    console.log('member', m.memberId, 'hasAvatar', !!thumb);
    if (!thumb) continue;
    const t = await get(thumb);
    console.log('  thumb', t.status, t.type, t.size);
    if (t.status !== 200) console.log('  thumbBody', t.body.toString('utf8').slice(0, 200));
    const o = await get(url);
    console.log('  orig', o.status, o.type, o.size);
    if (o.status !== 200) console.log('  origBody', o.body.toString('utf8').slice(0, 200));
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
