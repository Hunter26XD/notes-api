const request = require("supertest");
const { createApp } = require("../src/app");
const { createTestPool, resetDb } = require("./helpers/db");
const { createUser, TEST_JWT_SECRET } = require("./helpers/factories");

let pool;
let app;

beforeAll(() => {
  pool = createTestPool();
  app = createApp({ pool, jwtSecret: TEST_JWT_SECRET });
});
beforeEach(() => resetDb(pool));
afterAll(() => pool.end());

describe("POST /auth/register", () => {
  it("201, trả user + token dùng được, không lộ mật khẩu, lưu băm thay vì mật khẩu rõ", async () => {
    const res = await request(app).post("/auth/register").send({ email: "  Moi@Example.COM ", name: " Mới ", password: "matkhau-123" });
    expect(res.status).toBe(201);
    expect(res.body.user).toMatchObject({ email: "moi@example.com", name: "Mới" });
    expect(JSON.stringify(res.body)).not.toMatch(/password|hash/i);

    const row = (await pool.query("SELECT * FROM users WHERE id = $1", [res.body.user.id])).rows[0];
    expect(row.password_hash).not.toContain("matkhau-123");

    const list = await request(app).get("/notes").set("Authorization", `Bearer ${res.body.token}`);
    expect(list.status).toBe(200);
  });

  it("trùng email (không phân biệt hoa thường) → 409", async () => {
    await createUser(pool, { email: "trung@example.com" });
    const res = await request(app).post("/auth/register").send({ email: "TRUNG@example.com", password: "matkhau-123" });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("EMAIL_TAKEN");
  });

  it.each([
    ["email sai định dạng", { email: "khong-phai-email", password: "matkhau-123" }, "email"],
    ["thiếu email", { password: "matkhau-123" }, "email"],
    ["mật khẩu ngắn hơn 8 ký tự", { email: "a@example.com", password: "1234567" }, "password"],
    ["thiếu mật khẩu", { email: "a@example.com" }, "password"],
  ])("400: %s", async (_n, body, field) => {
    const res = await request(app).post("/auth/register").send(body);
    expect(res.status).toBe(400);
    expect(res.body.error.details.map((d) => d.field)).toContain(field);
    expect((await pool.query("SELECT count(*)::int AS n FROM users")).rows[0].n).toBe(0);
  });

  it("400 khi không gửi body", async () => {
    expect((await request(app).post("/auth/register")).status).toBe(400);
  });
});

describe("POST /auth/login", () => {
  it("email không phân biệt hoa thường, và không lộ mật khẩu trong phản hồi", async () => {
    const user = await createUser(pool, { email: "ha@example.com" });
    const res = await request(app).post("/auth/login").send({ email: " HA@Example.com ", password: user.password });
    expect(res.status).toBe(200);
    expect(res.body.user.id).toBe(user.id);
    expect(JSON.stringify(res.body)).not.toMatch(/password|hash/i);
  });

  it("email không tồn tại và sai mật khẩu cho cùng một phản hồi (không lộ email nào đã đăng ký)", async () => {
    const user = await createUser(pool);
    const wrongPass = await request(app).post("/auth/login").send({ email: user.email, password: "sai-mat-khau" });
    const noUser = await request(app).post("/auth/login").send({ email: "khong-co@example.com", password: "sai-mat-khau" });
    expect(wrongPass.status).toBe(401);
    expect(noUser.status).toBe(401);
    expect(noUser.body).toEqual(wrongPass.body);
  });

  it.each([["thiếu mật khẩu", { email: "a@example.com" }], ["thiếu email", { password: "x" }], ["password sai kiểu", { email: "a@example.com", password: 123 }]])(
    "400: %s",
    async (_n, body) => {
      expect((await request(app).post("/auth/login").send(body)).status).toBe(400);
    }
  );
});
