'use strict';
const db = require('../db');

(async () => {
  try {
    const cols = await db.query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_name = 'match_case_library' ORDER BY ordinal_position`
    );
    console.log('columns:', cols.rows.map((x) => x.column_name).join(', '));
    const count = await db.countMatchCaseLibrary();
    console.log('count:', count);
    const bySource = await db.query(
      `SELECT source, COUNT(*)::int AS n FROM match_case_library GROUP BY source ORDER BY n DESC`
    ).catch(() => ({ rows: [] }));
    console.log('by source:', bySource.rows);
    const dates = await db.listDatesForCaseSeeding(5);
    console.log('dates sample:', dates.length);
    const queue = await db.query(
      `SELECT status, COUNT(*)::int AS n FROM decision_queue GROUP BY status`
    ).catch(() => ({ rows: [] }));
    console.log('queue:', queue.rows);
  } catch (e) {
    console.error(e);
  }
  process.exit(0);
})();
