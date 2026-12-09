'use strict';
const db = require('../db');

(async () => {
  const before = await db.query('SELECT COUNT(*)::int AS n FROM match_case_library');
  const { rowCount } = await db.query(`
    DELETE FROM match_case_library a
    USING match_case_library b
    WHERE a.source = 'date_history'
      AND b.source = 'date_history'
      AND a.id > b.id
      AND COALESCE(a.case_key, '') = COALESCE(b.case_key, '')
      AND COALESCE(a.case_key, '') <> ''
  `);
  const legacy = await db.query(`
    DELETE FROM match_case_library a
    WHERE a.source = 'date_history'
      AND (a.case_key IS NULL OR a.case_key = '')
      AND EXISTS (
        SELECT 1 FROM match_case_library b
        WHERE b.source = 'date_history'
          AND b.id < a.id
          AND b.seeker_profile_hash = a.seeker_profile_hash
          AND b.candidate_profile_hash = a.candidate_profile_hash
      )
  `);
  const after = await db.query('SELECT COUNT(*)::int AS n FROM match_case_library');
  const bySource = await db.query(
    `SELECT source, COUNT(*)::int AS n FROM match_case_library GROUP BY source`,
  );
  console.log('before:', before.rows[0].n);
  console.log('deleted by case_key:', rowCount);
  console.log('deleted legacy null key:', legacy.rowCount);
  console.log('after:', after.rows[0].n);
  console.log('by source:', bySource.rows);
  process.exit(0);
})();
