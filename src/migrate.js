// Runner migration tối giản: chạy từng file .sql theo thứ tự tên, mỗi file một transaction,
// ghi lại vào bảng schema_migrations nên chạy nhiều lần vẫn an toàn.
const fs = require("fs");
const path = require("path");
const { Client } = require("pg");
const { createPool } = require("./db");

const MIGRATIONS_DIR = path.join(__dirname, "..", "migrations");

// Tạo database nếu chưa có (kết nối vào DB `postgres` để tạo)
async function ensureDatabase(url) {
  const u = new URL(url);
  const dbName = decodeURIComponent(u.pathname.slice(1));
  u.pathname = "/postgres";
  const admin = new Client({ connectionString: u.toString() });
  await admin.connect();
  try {
    const { rowCount } = await admin.query("SELECT 1 FROM pg_database WHERE datname = $1", [dbName]);
    if (!rowCount) await admin.query(`CREATE DATABASE "${dbName.replace(/"/g, '""')}"`);
  } finally {
    await admin.end();
  }
}

async function migrate(pool) {
  await pool.query(
    "CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())"
  );
  const files = fs.readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith(".sql")).sort();
  const applied = new Set((await pool.query("SELECT name FROM schema_migrations")).rows.map((r) => r.name));
  for (const file of files) {
    if (applied.has(file)) continue;
    const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), "utf8");
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(sql);
      await client.query("INSERT INTO schema_migrations (name) VALUES ($1)", [file]);
      await client.query("COMMIT");
      console.log(`[migrate] đã chạy ${file}`);
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }
}

module.exports = { migrate, ensureDatabase };

if (require.main === module) {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("Thiếu biến môi trường DATABASE_URL");
    process.exit(1);
  }
  (async () => {
    await ensureDatabase(url);
    const pool = createPool(url);
    try {
      await migrate(pool);
    } finally {
      await pool.end();
    }
  })().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
