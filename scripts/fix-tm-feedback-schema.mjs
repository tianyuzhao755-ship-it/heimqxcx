/**
 * 修复本地 tuesday_match_feedback 缺列（id / updated_at / decision / created_at）
 */
import dotenv from "dotenv";
import path from "path";
import { createRequire } from "module";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, "..");
dotenv.config({ path: path.join(root, ".env") });
const require = createRequire(import.meta.url);
const { Pool } = require("pg");

const pool = new Pool({ connectionString: process.env.DATABASE_URL });

async function hasColumn(table, column) {
  const { rows } = await pool.query(
    `SELECT 1 FROM information_schema.columns
     WHERE table_schema='public' AND table_name=$1 AND column_name=$2`,
    [table, column]
  );
  return rows.length > 0;
}

async function run() {
  const table = "tuesday_match_feedback";
  const adds = [
    ["decision", `ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS decision TEXT NOT NULL DEFAULT 'pending'`],
    ["created_at", `ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`],
    ["updated_at", `ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`],
    ["member_id", `ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS member_id TEXT`],
    ["partner_id", `ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS partner_id TEXT`],
    ["reject_reasons", `ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS reject_reasons JSONB NOT NULL DEFAULT '[]'`],
    ["report_reason", `ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS report_reason TEXT NOT NULL DEFAULT ''`],
    ["complaint_admin_note", `ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS complaint_admin_note TEXT NOT NULL DEFAULT ''`],
  ];

  for (const [col, sql] of adds) {
    const exists = await hasColumn(table, col);
    if (!exists) {
      await pool.query(sql);
      console.log(`+ added ${table}.${col}`);
    } else {
      console.log(`= keep ${table}.${col}`);
    }
  }

  // backfill updated_at from submitted_at if present
  if (await hasColumn(table, "submitted_at")) {
    await pool.query(`
      UPDATE tuesday_match_feedback
      SET updated_at = COALESCE(updated_at, submitted_at, NOW())
      WHERE updated_at IS NULL OR updated_at < COALESCE(submitted_at, updated_at)
    `);
  }

  if (!(await hasColumn(table, "id"))) {
    await pool.query(`ALTER TABLE ${table} ADD COLUMN id SERIAL`);
    // promote to PK if table has no PK
    const { rows: pks } = await pool.query(`
      SELECT 1 FROM information_schema.table_constraints
      WHERE table_schema='public' AND table_name=$1 AND constraint_type='PRIMARY KEY'
    `, [table]);
    if (!pks.length) {
      await pool.query(`ALTER TABLE ${table} ADD PRIMARY KEY (id)`);
      console.log("+ added PRIMARY KEY (id)");
    } else {
      console.log("+ added id SERIAL (existing PK kept)");
    }
  } else {
    console.log("= keep tuesday_match_feedback.id");
  }

  // ensure unique (week_key, member_id) for upsert
  await pool.query(`
    DO $$ BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'tuesday_match_feedback_week_member_uidx'
      ) THEN
        BEGIN
          ALTER TABLE tuesday_match_feedback
            ADD CONSTRAINT tuesday_match_feedback_week_member_uidx UNIQUE (week_key, member_id);
        EXCEPTION WHEN others THEN
          RAISE NOTICE 'skip unique(week_key, member_id): %', SQLERRM;
        END;
      END IF;
    END $$;
  `);

  const { rows } = await pool.query(`
    SELECT column_name FROM information_schema.columns
    WHERE table_schema='public' AND table_name='tuesday_match_feedback'
    ORDER BY ordinal_position
  `);
  console.log("columns:", rows.map((r) => r.column_name).join(", "));
  await pool.end();
  console.log("done");
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
