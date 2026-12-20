// Các nhánh lỗi: lỗi DB bất ngờ, cấu hình production, migration hỏng.
const fs = require("fs");
const os = require("os");
const path = require("path");
const request = require("supertest");
const { createApp } = require("../src/app");
const { createPool } = require("../src/db");
const { migrate, ensureDatabase } = require("../src/migrate");
const { createTestPool, resetDb } = require("./helpers/db");
const { testDatabaseUrl } = require("./helpers/env");
const { createUser, TEST_JWT_SECRET } = require("./helpers/factories");

describe("lỗi hệ thống", () => {
  let pool;
  let user;
  beforeAll(async () => {
    pool = createTestPool();
    await resetDb(pool);
    user = await createUser(pool);
  });
  afterAll(() => pool.end());

  it("lỗi DB bất ngờ → 500 chung chung, không lộ chi tiết nội bộ", async () => {
    const realQuery = pool.query.bind(pool);
    const broken = {
      // cho qua bước xác thực (SELECT users), hỏng ở truy vấn notes
      query: (sql, params) => (/FROM users/.test(sql) ? realQuery(sql, params) : Promise.reject(new Error("connection reset: bí mật nội bộ"))),
    };
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const app = createApp({ pool: broken, jwtSecret: TEST_JWT_SECRET });

    const res = await request(app).get("/notes").set("Authorization", `Bearer ${user.token}`);

    expect(res.status).toBe(500);
    expect(res.body.error.code).toBe("INTERNAL_ERROR");
    expect(JSON.stringify(res.body)).not.toContain("bí mật nội bộ");
    expect(spy).toHaveBeenCalled(); // lỗi vẫn được ghi log phía server
    spy.mockRestore();
  });

  it("đăng ký gặp lỗi DB khác lỗi trùng email → 500 (không bị nuốt thành 409)", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const broken = { query: () => Promise.reject(Object.assign(new Error("disk full"), { code: "53100" })) };
    const app = createApp({ pool: broken, jwtSecret: TEST_JWT_SECRET });
    const res = await request(app).post("/auth/register").send({ email: "a@example.com", password: "matkhau-123" });
    expect(res.status).toBe(500);
    spy.mockRestore();
  });

  it("production mà dùng JWT_SECRET mặc định → từ chối khởi tạo app", () => {
    const old = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    try {
      expect(() => createApp({ pool })).toThrow(/JWT_SECRET/);
      expect(() => createApp({ pool, jwtSecret: "secret-that-su" })).not.toThrow();
    } finally {
      process.env.NODE_ENV = old;
    }
  });
});

describe("migration hỏng", () => {
  const dbUrl = () => {
    const u = new URL(testDatabaseUrl());
    u.pathname = "/notes_migrate_fail_test";
    return u.toString();
  };

  it("migration lỗi bị rollback hoàn toàn và không được ghi nhận là đã chạy", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mig-"));
    fs.writeFileSync(path.join(dir, "001_ok.sql"), "CREATE TABLE a (id int);");
    fs.writeFileSync(path.join(dir, "002_hong.sql"), "CREATE TABLE b (id int); SELECT khong_ton_tai FROM nowhere;");

    await ensureDatabase(dbUrl());
    const p = createPool(dbUrl());
    try {
      await expect(migrate(p, dir)).rejects.toThrow();
      const tables = (await p.query("SELECT tablename FROM pg_tables WHERE schemaname='public'")).rows.map((r) => r.tablename);
      expect(tables).toContain("a"); // migration trước đó vẫn giữ
      expect(tables).not.toContain("b"); // migration lỗi bị rollback, không để lại bảng dở dang
      const applied = (await p.query("SELECT name FROM schema_migrations")).rows.map((r) => r.name);
      expect(applied).toEqual(["001_ok.sql"]);
    } finally {
      await p.end();
      const u = new URL(dbUrl());
      u.pathname = "/postgres";
      const { Client } = require("pg");
      const admin = new Client({ connectionString: u.toString() });
      await admin.connect();
      await admin.query("DROP DATABASE IF EXISTS notes_migrate_fail_test WITH (FORCE)");
      await admin.end();
    }
  });
});
