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

describe("auth", () => {
  it("đăng nhập đúng → 200 + token dùng được cho /notes", async () => {
    const user = await createUser(pool);
    const login = await request(app).post("/auth/login").send({ email: user.email, password: user.password });
    expect(login.status).toBe(200);

    const res = await request(app).get("/notes").set("Authorization", `Bearer ${login.body.token}`);
    expect(res.status).toBe(200);
  });

  it("sai mật khẩu → 401", async () => {
    const user = await createUser(pool);
    const res = await request(app).post("/auth/login").send({ email: user.email, password: "sai-mat-khau" });
    expect(res.status).toBe(401);
  });

  it("đăng ký trùng email → 409", async () => {
    const user = await createUser(pool);
    const res = await request(app).post("/auth/register").send({ email: user.email, password: "matkhau-moi-123" });
    expect(res.status).toBe(409);
  });
});
