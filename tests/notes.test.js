const request = require("supertest");
const { createApp } = require("../src/app");
const { createTestPool, resetDb } = require("./helpers/db");
const { createUser, createNote, TEST_JWT_SECRET } = require("./helpers/factories");

let pool;
let app;
let an;
let binh;

const auth = (user) => ({ Authorization: `Bearer ${user.token}` });
const notesOf = async (userId) => (await pool.query("SELECT * FROM notes WHERE user_id = $1 ORDER BY created_at", [userId])).rows;

beforeAll(() => {
  pool = createTestPool();
  app = createApp({ pool, jwtSecret: TEST_JWT_SECRET });
});

beforeEach(async () => {
  await resetDb(pool);
  an = await createUser(pool, { name: "An" });
  binh = await createUser(pool, { name: "Bình" });
});

afterAll(async () => {
  await pool.end();
});

describe("POST /notes", () => {
  it("trả 201 và lưu đúng userId của người gọi", async () => {
    const res = await request(app).post("/notes").set(auth(an)).send({ title: "Học Testcontainers", tags: ["Test"] });

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ title: "Học Testcontainers", tags: ["test"], pinned: false });
    expect(res.body).not.toHaveProperty("userId");

    const rows = await notesOf(an.id);
    expect(rows).toHaveLength(1);
    expect(rows[0].id).toBe(res.body.id);
    expect(rows[0].user_id).toBe(an.id);
  });

  it("bỏ qua userId do client gửi trong body", async () => {
    const res = await request(app).post("/notes").set(auth(an)).send({ title: "Giả mạo", userId: binh.id });

    expect(res.status).toBe(201);
    expect(await notesOf(an.id)).toHaveLength(1); // note thuộc về An (người gọi)
    expect(await notesOf(binh.id)).toHaveLength(0); // Bình không bị "tặng" note
  });

  it("trả 401 khi thiếu token", async () => {
    const res = await request(app).post("/notes").send({ title: "Không token" });

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHORIZED");
    expect((await pool.query("SELECT count(*)::int AS n FROM notes")).rows[0].n).toBe(0);
  });

  it("trả 401 khi token sai chữ ký", async () => {
    const res = await request(app).post("/notes").set("Authorization", "Bearer token.gia.mao").send({ title: "x" });
    expect(res.status).toBe(401);
  });

  it.each([["rỗng", ""], ["chỉ có khoảng trắng", "   "]])("trả 400 nếu title %s", async (_label, title) => {
    const res = await request(app).post("/notes").set(auth(an)).send({ title });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
    expect(res.body.error.details[0].field).toBe("title");
    expect(await notesOf(an.id)).toHaveLength(0);
  });
});

describe("GET /notes", () => {
  it("chỉ trả về ghi chú của chính user đó", async () => {
    const mine = await createNote(pool, an, { title: "Của An" });
    await createNote(pool, binh, { title: "Của Bình" });

    const res = await request(app).get("/notes").set(auth(an));

    expect(res.status).toBe(200);
    expect(res.body.data.map((n) => n.id)).toEqual([mine.id]);
    expect(JSON.stringify(res.body)).not.toContain("Của Bình");
  });

  it.each(["password", "title;DROP TABLE notes", "-"])("trả 400 với ?sort=%s không hợp lệ", async (sort) => {
    const res = await request(app).get("/notes").query({ sort }).set(auth(an));

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
    expect(res.body.error.details[0].field).toBe("sort");
  });

  it("sắp xếp đúng theo ?sort=title", async () => {
    for (const title of ["Cam", "ổi", "Ba"]) await createNote(pool, an, { title });
    const res = await request(app).get("/notes").query({ sort: "title" }).set(auth(an));
    expect(res.body.data.map((n) => n.title)).toEqual(["Ba", "Cam", "ổi"]);
  });

  it("phân trang trả về đúng số lượng limit và không lặp/bỏ sót khi dùng cursor", async () => {
    const created = [];
    for (let i = 1; i <= 5; i++) created.push(await createNote(pool, an, { title: `Note ${i}` }));
    await createNote(pool, binh, { title: "Của Bình" });

    const p1 = await request(app).get("/notes").query({ limit: 2 }).set(auth(an));
    expect(p1.status).toBe(200);
    expect(p1.body.data).toHaveLength(2);
    expect(p1.body.pageInfo).toMatchObject({ limit: 2, hasMore: true });

    const p2 = await request(app).get("/notes").query({ limit: 2, cursor: p1.body.pageInfo.nextCursor }).set(auth(an));
    expect(p2.body.data).toHaveLength(2);

    const p3 = await request(app).get("/notes").query({ limit: 2, cursor: p2.body.pageInfo.nextCursor }).set(auth(an));
    expect(p3.body.data).toHaveLength(1);
    expect(p3.body.pageInfo).toMatchObject({ hasMore: false, nextCursor: null });

    const ids = [...p1.body.data, ...p2.body.data, ...p3.body.data].map((n) => n.id);
    expect(new Set(ids).size).toBe(5);
    expect(ids).toEqual(created.map((n) => n.id).reverse()); // mới nhất trước
  });

  it("trả 400 khi limit vượt quá 50", async () => {
    const res = await request(app).get("/notes").query({ limit: 999 }).set(auth(an));
    expect(res.status).toBe(400);
  });

  it("trả 400 khi cursor giả", async () => {
    const res = await request(app).get("/notes").query({ cursor: "abc" }).set(auth(an));
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("INVALID_CURSOR");
  });
});

describe("PATCH /notes/:id", () => {
  it("chủ sở hữu sửa được", async () => {
    const note = await createNote(pool, an, { title: "Cũ" });
    const res = await request(app).patch(`/notes/${note.id}`).set(auth(an)).send({ title: "Mới" });
    expect(res.status).toBe(200);
    expect(res.body.title).toBe("Mới");
  });

  it("user khác gọi → 404 và dữ liệu gốc giữ nguyên", async () => {
    const note = await createNote(pool, an, { title: "Gốc", content: "Giữ nguyên", pinned: false });

    const res = await request(app).patch(`/notes/${note.id}`).set(auth(binh)).send({ title: "Sửa trộm", pinned: true });

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("NOT_FOUND");
    const { rows } = await pool.query("SELECT * FROM notes WHERE id = $1", [note.id]);
    expect(rows[0]).toEqual(note); // toàn bộ hàng (kể cả updated_at) không đổi
  });

  it("id không phải UUID → 404 (không phải 500)", async () => {
    const res = await request(app).patch("/notes/khong-phai-uuid").set(auth(an)).send({ title: "x" });
    expect(res.status).toBe(404);
  });
});

describe("DELETE /notes/:id", () => {
  it("chủ sở hữu xóa được (204)", async () => {
    const note = await createNote(pool, an);
    const res = await request(app).delete(`/notes/${note.id}`).set(auth(an));
    expect(res.status).toBe(204);
    expect(await notesOf(an.id)).toHaveLength(0);
  });

  it("user khác gọi → 404 và dữ liệu gốc giữ nguyên", async () => {
    const note = await createNote(pool, an, { title: "Không được xóa" });

    const res = await request(app).delete(`/notes/${note.id}`).set(auth(binh));

    expect(res.status).toBe(404);
    const { rows } = await pool.query("SELECT * FROM notes WHERE id = $1", [note.id]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toEqual(note);
  });
});
