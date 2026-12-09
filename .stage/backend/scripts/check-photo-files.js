require('../load-env');
const db = require('../db');
const fs = require('fs');
const path = require('path');

(async () => {
  const UP = process.env.UPLOADS_DIR || path.join(__dirname, '..', '..', 'uploads');
  console.log('env UPLOADS_DIR', process.env.UPLOADS_DIR || '(unset)');
  console.log('resolved', UP);
  await db.waitForDb();
  const { rows } = await db.query(
    'SELECT member_id, photo_id, filename FROM member_photos ORDER BY created_at DESC NULLS LAST LIMIT 20'
  );
  let ok = 0;
  let miss = 0;
  for (const r of rows) {
    const p = path.join(UP, 'members', r.member_id, r.filename);
    const alt = path.join(__dirname, '..', '..', 'uploads', 'members', r.member_id, r.filename);
    const exists = fs.existsSync(p);
    const altExists = fs.existsSync(alt);
    console.log(exists ? 'OK' : 'MISS', r.member_id, r.filename, altExists && !exists ? `(exists in project uploads)` : '');
    if (exists) ok += 1;
    else miss += 1;
  }
  console.log('summary ok', ok, 'miss', miss);
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
