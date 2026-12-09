import pg from "pg";
import fs from "fs";
import path from "path";

const { Pool } = pg;

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 10,
});

/** 旧版 React 发现页用 events(id)；心动互选用 events(event_id)，冲突时先改名 */
export async function migrateLegacyEventsTable(): Promise<void> {
  await pool.query(`
    DO $$ BEGIN
      IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'events' AND column_name = 'id'
      ) AND NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'events' AND column_name = 'event_id'
      ) THEN
        IF EXISTS (
          SELECT 1 FROM information_schema.tables
          WHERE table_schema = 'public' AND table_name = 'event_participants'
        ) THEN
          ALTER TABLE event_participants RENAME TO legacy_event_participants;
        END IF;
        ALTER TABLE events RENAME TO legacy_events;
      END IF;
    END $$;
  `);
}

/** 为心动互选后台补齐周二匹配反馈扩展列（与 init.sql 旧表兼容） */
export async function migrateHeartpickTuesdayColumns(): Promise<void> {
  await pool.query(`
    ALTER TABLE tuesday_match_feedback
      ADD COLUMN IF NOT EXISTS complaint_status TEXT,
      ADD COLUMN IF NOT EXISTS complaint_admin_note TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS partner_id TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS member_id TEXT,
      ADD COLUMN IF NOT EXISTS reject_reasons JSONB NOT NULL DEFAULT '[]',
      ADD COLUMN IF NOT EXISTS report_reason TEXT NOT NULL DEFAULT '';
  `);
}

export async function initDatabase(): Promise<void> {
  await migrateLegacyEventsTable();
  const initSqlPath = path.join(process.cwd(), "server", "init.sql");
  const sql = fs.readFileSync(initSqlPath, "utf-8");
  await pool.query(sql);
  const { ensureSocialCommunityTables, ensureSocialRegistrationColumns } = await import(
    "./memberSocialDb.js"
  );
  await ensureSocialCommunityTables();
  await ensureSocialRegistrationColumns();
  console.log("[DB] PostgreSQL initialized successfully.");
}

export async function query<T extends pg.QueryResultRow = pg.QueryResultRow>(
  text: string,
  params?: unknown[]
): Promise<pg.QueryResult<T>> {
  return pool.query<T>(text, params);
}

export { pool };
