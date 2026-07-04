import pg from "pg";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const appUrl = process.env.DATABASE_URL || "postgresql://heimeiqiu:heimeiqiu_secret@127.0.0.1:5435/heimeiqiu";
const adminUrl = process.env.ADMIN_DATABASE_URL || "postgresql://postgres:postgres@127.0.0.1:5432/postgres";

async function initSchema(pool) {
  const sql = fs.readFileSync(path.join(__dirname, "..", "server", "init.sql"), "utf8");
  await pool.query(sql);
}

async function setupViaAdmin() {
  const admin = new pg.Pool({ connectionString: adminUrl });
  await admin.query(`
    DO $$ BEGIN
      CREATE USER heimeiqiu WITH PASSWORD 'heimeiqiu_secret';
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$;
  `);
  const exists = await admin.query("SELECT 1 FROM pg_database WHERE datname = 'heimeiqiu'");
  if (exists.rowCount === 0) {
    await admin.query("CREATE DATABASE heimeiqiu OWNER heimeiqiu");
  }
  await admin.query("GRANT ALL PRIVILEGES ON DATABASE heimeiqiu TO heimeiqiu");
  await admin.end();

  const app = new pg.Pool({ connectionString: appUrl });
  await initSchema(app);
  await app.end();
}

async function setupViaDocker() {
  const app = new pg.Pool({ connectionString: appUrl });
  await initSchema(app);
  await app.end();
}

async function main() {
  try {
    await setupViaAdmin();
  } catch {
    console.log("Local admin unavailable, trying Docker DATABASE_URL...");
    await setupViaDocker();
  }
  console.log("PostgreSQL ready:", appUrl);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
