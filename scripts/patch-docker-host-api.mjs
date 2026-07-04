#!/usr/bin/env node
/** 向运行中的 meiqiu-backend 容器注入主理人 API（不重建镜像） */
import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');
const container = process.env.MEIQIU_BACKEND_CONTAINER || 'meiqiu-backend';
const hostFile = path.join(root, 'heartpick-backend', 'social-activity-host.js');

const routesBlock = `
app.get('/api/social-activities/hosts/by-phone/:phone', async (req, res) => {
  try {
    const result = await socialActivityHost.getHostProfile('', req.params.phone, req);
    if (result.error) {
      const status = result.notFound ? 404 : 400;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e.message || '加载主理人失败' });
  }
});

app.get('/api/social-activities/hosts/:hostMemberId', async (req, res) => {
  try {
    const result = await socialActivityHost.getHostProfile(
      req.params.hostMemberId,
      req.query.phone,
      req
    );
    if (result.error) {
      const status = result.notFound ? 404 : 400;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e.message || '加载主理人失败' });
  }
});
`;

function sh(cmd) {
  execSync(cmd, { stdio: 'inherit', shell: true });
}

function main() {
  sh(`docker cp "${hostFile}" ${container}:/app/social-activity-host.js`);

  const tmp = path.join(root, '.tmp-index-patch.js');
  fs.writeFileSync(
    tmp,
    `const fs = require('fs');
const p = '/app/index.js';
let s = fs.readFileSync(p, 'utf8');
if (!s.includes('social-activity-host')) {
  s = s.replace(
    "const socialActivities = require('./social-activities');",
    "const socialActivities = require('./social-activities');\\nconst socialActivityHost = require('./social-activity-host');"
  );
}
if (!s.includes('/api/social-activities/hosts/')) {
  const anchor = "app.get('/api/social-activities/:activityId/cover'";
  const block = ${JSON.stringify(routesBlock)} + '\\n\\n' + anchor;
  if (!s.includes(anchor)) throw new Error('anchor not found in index.js');
  s = s.replace(anchor, block);
  fs.writeFileSync(p, s);
  console.log('Patched index.js with host routes');
} else {
  console.log('Host routes already present');
}
`
  );

  sh(`docker cp "${tmp}" ${container}:/tmp/patch-host-api.js`);
  sh(`docker exec ${container} node /tmp/patch-host-api.js`);
  fs.unlinkSync(tmp);

  sh(`docker restart ${container}`);
  console.log('meiqiu-backend restarted');
}

main();
