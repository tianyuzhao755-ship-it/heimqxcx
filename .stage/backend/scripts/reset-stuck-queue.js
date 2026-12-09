'use strict';
const db = require('../db');

(async () => {
  const before = await db.query(
    `SELECT status, COUNT(*)::int AS n FROM decision_queue GROUP BY status ORDER BY status`,
  );
  console.log('before:', before.rows);

  const reclaimed = await db.query(
    `UPDATE decision_queue SET status = 'pending', updated_at = NOW() - INTERVAL '1 hour'
     WHERE status = 'processing'
     RETURNING id`,
  );
  console.log('reclaimed:', reclaimed.rowCount);

  const after = await db.query(
    `SELECT status, COUNT(*)::int AS n FROM decision_queue GROUP BY status ORDER BY status`,
  );
  console.log('after:', after.rows);

  const m = require('../member-manage');
  const r = await m.processCopilotQueue();
  console.log('process:', r);
  const d = await m.getCopilotAnalytics();
  console.log('queue:', d.dashboard?.queue);
  process.exit(0);
})();
