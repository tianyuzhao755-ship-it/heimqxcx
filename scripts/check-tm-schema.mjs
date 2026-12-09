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
const { rows } = await pool.query(`
  SELECT table_name, column_name
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name LIKE 'tuesday_match%'
  ORDER BY table_name, ordinal_position
`);
console.log(rows.map((x) => `${x.table_name}.${x.column_name}`).join("\n"));
await pool.end();
