// Kiểm tra runner migration trên một DB tạm riêng (notes_migrate_test) rồi xóa đi.
const { Client } = require("pg");
const { createPool } = require("../src/db");
const { migrate, ensureDatabase } = require("../src/migrate");
const { testDatabaseUrl } = require("./helpers/env");

const tempUrl = () => {
  const u = new URL(testDatabaseUrl());
  u.pathname = "/notes_migrate_test";
  return u.toString();
};

async function dropTempDb() {
  const u = new URL(tempUrl());
  u.pathname = "/postgres";
  const admin = new Client({ connectionString: u.toString() });
  await admin.connect();
  await admin.query("DROP DATABASE IF EXISTS notes_migrate_test WITH (FORCE)");
  await admin.end();
}

beforeAll(dropTempDb);
afterAll(dropTempDb);

describe("migrate", () => {
  it("ensureDatabase tạo DB mới và gọi lại nhiều lần không lỗi", async () => {
    await ensureDatabase(tempUrl());
    await expect(ensureDatabase(tempUrl())).resolves.toBeUndefined();
  });

  it("migrate tạo đủ bảng và chạy lại thì không áp dụng lần hai", async () => {
    const pool = createPool(tempUrl());
    try {
      await migrate(pool);
      await migrate(pool); // lần hai phải là no-op

      const tables = (await pool.query("SELECT tablename FROM pg_tables WHERE schemaname = 'public'")).rows.map((r) => r.tablename);
      expect(tables).toEqual(expect.arrayContaining(["users", "notes", "schema_migrations"]));

      const applied = (await pool.query("SELECT name FROM schema_migrations")).rows;
      expect(applied.map((r) => r.name)).toEqual(["001_init.sql"]);
    } finally {
      await pool.end();
    }
  });

  it("DB sau migrate có ràng buộc UNIQUE email", async () => {
    const pool = createPool(tempUrl());
    try {
      await pool.query("INSERT INTO users (email, password_hash) VALUES ('a@x.com', 'h')");
      await expect(pool.query("INSERT INTO users (email, password_hash) VALUES ('a@x.com', 'h')")).rejects.toMatchObject({ code: "23505" });
    } finally {
      await pool.end();
    }
  });
});
