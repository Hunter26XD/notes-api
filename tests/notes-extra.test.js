// Bổ sung phủ business logic của /notes: validate, bộ lọc, sắp xếp, cursor, ghim, middleware xác thực...
const request = require("supertest");
const jwt = require("jsonwebtoken");
const { createApp } = require("../src/app");
const { createTestPool, resetDb } = require("./helpers/db");
const { createUser, createNote, TEST_JWT_SECRET } = require("./helpers/factories");

let pool;
let app;
let an;
let binh;

const auth = (user) => ({ Authorization: `Bearer ${user.token}` });
const getRow = async (id) => (await pool.query("SELECT * FROM notes WHERE id = $1", [id])).rows[0];
const UNKNOWN_ID = "00000000-0000-4000-8000-000000000000";

beforeAll(() => {
  pool = createTestPool();
  app = createApp({ pool, jwtSecret: TEST_JWT_SECRET });
});
beforeEach(async () => {
  await resetDb(pool);
  an = await createUser(pool, { name: "An" });
  binh = await createUser(pool, { name: "Bình" });
});
afterAll(() => pool.end());

describe("middleware xác thực", () => {
  const cases = {
    "token ký bằng secret khác": () => jwt.sign({ sub: an.id }, "secret-khac"),
    "token hết hạn": () => jwt.sign({ sub: an.id }, TEST_JWT_SECRET, { expiresIn: -10 }),
    "token có sub không phải UUID": () => jwt.sign({ sub: "123" }, TEST_JWT_SECRET),
    "token của user không còn tồn tại": () => jwt.sign({ sub: UNKNOWN_ID }, TEST_JWT_SECRET),
  };
  it.each(Object.entries(cases))("%s → 401", async (_name, makeToken) => {
    const res = await request(app).get("/notes").set("Authorization", `Bearer ${makeToken()}`);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHORIZED");
  });

  it("scheme không phải Bearer → 401", async () => {
    const res = await request(app).get("/notes").set("Authorization", `Basic ${an.token}`);
    expect(res.status).toBe(401);
  });

  it("user bị xóa khỏi DB thì token cũ không dùng được nữa", async () => {
    await pool.query("DELETE FROM users WHERE id = $1", [an.id]);
    const res = await request(app).get("/notes").set(auth(an));
    expect(res.status).toBe(401);
  });

  it.each([
    ["GET", "/notes"], ["GET", `/notes/${UNKNOWN_ID}`], ["PATCH", `/notes/${UNKNOWN_ID}`],
    ["DELETE", `/notes/${UNKNOWN_ID}`], ["PUT", `/notes/${UNKNOWN_ID}/pin`], ["DELETE", `/notes/${UNKNOWN_ID}/pin`],
  ])("%s %s thiếu token → 401", async (method, url) => {
    const res = await request(app)[method.toLowerCase()](url);
    expect(res.status).toBe(401);
  });
});

describe("POST /notes — dữ liệu và validate", () => {
  it("áp dụng giá trị mặc định (content rỗng, tags rỗng, pinned=false)", async () => {
    const res = await request(app).post("/notes").set(auth(an)).send({ title: "Chỉ có tiêu đề" });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ content: "", tags: [], pinned: false });
    expect(res.body.createdAt).toBe(res.body.updatedAt);
  });

  it("chuẩn hóa dữ liệu: trim title, tag viết thường + trim", async () => {
    const res = await request(app).post("/notes").set(auth(an)).send({ title: "  Tiêu đề  ", tags: [" Work ", "URGENT"] });
    expect(res.body.title).toBe("Tiêu đề");
    expect(res.body.tags).toEqual(["work", "urgent"]);
  });

  it("bỏ qua id / createdAt do client gửi lên", async () => {
    const res = await request(app)
      .post("/notes").set(auth(an))
      .send({ title: "x", id: UNKNOWN_ID, createdAt: "2000-01-01T00:00:00.000Z" });
    expect(res.status).toBe(201);
    expect(res.body.id).not.toBe(UNKNOWN_ID);
    expect(new Date(res.body.createdAt).getFullYear()).toBeGreaterThan(2000);
  });

  it.each([
    ["title dài hơn 120 ký tự", { title: "a".repeat(121) }, "title"],
    ["title không phải chuỗi", { title: 123 }, "title"],
    ["thiếu title", { content: "chỉ có nội dung" }, "title"],
    ["content dài hơn 10.000 ký tự", { title: "x", content: "a".repeat(10001) }, "content"],
    ["tags không phải mảng", { title: "x", tags: "work" }, "tags"],
    ["quá 5 tag", { title: "x", tags: ["a", "b", "c", "d", "e", "f"] }, "tags"],
    ["tag dài hơn 20 ký tự", { title: "x", tags: ["a".repeat(21)] }, "tags.0"],
    ["tag rỗng", { title: "x", tags: ["  "] }, "tags.0"],
    ["pinned không phải boolean", { title: "x", pinned: "yes" }, "pinned"],
  ])("trả 400: %s", async (_name, body, field) => {
    const res = await request(app).post("/notes").set(auth(an)).send(body);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
    expect(res.body.error.details.map((d) => d.field)).toContain(field);
    expect((await pool.query("SELECT count(*)::int AS n FROM notes")).rows[0].n).toBe(0);
  });

  it("trả 400 khi không gửi body", async () => {
    const res = await request(app).post("/notes").set(auth(an));
    expect(res.status).toBe(400);
  });

  it("trả 400 INVALID_JSON khi body không phải JSON", async () => {
    const res = await request(app).post("/notes").set(auth(an)).set("Content-Type", "application/json").send("{khong-hop-le");
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("INVALID_JSON");
  });

  it("trả 413 khi body vượt quá 64kb", async () => {
    const res = await request(app).post("/notes").set(auth(an)).send({ title: "x", content: "a".repeat(70000) });
    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe("PAYLOAD_TOO_LARGE");
  });
});

describe("GET /notes/:id", () => {
  it("chủ sở hữu xem được", async () => {
    const note = await createNote(pool, an, { title: "Xem được" });
    const res = await request(app).get(`/notes/${note.id}`).set(auth(an));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: note.id, title: "Xem được" });
    expect(res.body).not.toHaveProperty("userId");
    expect(res.body).not.toHaveProperty("user_id");
  });

  it("note của user khác → 404", async () => {
    const note = await createNote(pool, an);
    expect((await request(app).get(`/notes/${note.id}`).set(auth(binh))).status).toBe(404);
  });

  it.each([["UUID không tồn tại", UNKNOWN_ID], ["id không phải UUID", "abc"]])("%s → 404", async (_n, id) => {
    const res = await request(app).get(`/notes/${id}`).set(auth(an));
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("NOT_FOUND");
  });
});

describe("GET /notes — bộ lọc", () => {
  beforeEach(async () => {
    await createNote(pool, an, { title: "Họp nhóm", tags: ["work"], pinned: true });
    await createNote(pool, an, { title: "Mua sữa", tags: ["home"] });
    await createNote(pool, an, { title: "Báo cáo tuần", tags: ["work", "urgent"] });
    await createNote(pool, binh, { title: "Họp của Bình", tags: ["work"], pinned: true });
  });
  const titles = (res) => res.body.data.map((n) => n.title).sort();

  it("lọc theo tag (không phân biệt hoa thường)", async () => {
    const res = await request(app).get("/notes").query({ tag: "WORK" }).set(auth(an));
    expect(titles(res)).toEqual(["Báo cáo tuần", "Họp nhóm"]);
  });

  it("lọc pinned=true và pinned=false", async () => {
    const t = await request(app).get("/notes").query({ pinned: "true" }).set(auth(an));
    expect(titles(t)).toEqual(["Họp nhóm"]);
    const f = await request(app).get("/notes").query({ pinned: "false" }).set(auth(an));
    expect(titles(f)).toEqual(["Báo cáo tuần", "Mua sữa"]);
  });

  it("pinned không hợp lệ → 400", async () => {
    const res = await request(app).get("/notes").query({ pinned: "yes" }).set(auth(an));
    expect(res.status).toBe(400);
  });

  it("tìm kiếm q theo tiêu đề, không phân biệt hoa thường", async () => {
    const res = await request(app).get("/notes").query({ q: "HỌP" }).set(auth(an));
    expect(titles(res)).toEqual(["Họp nhóm"]); // không lẫn note "Họp của Bình"
  });

  it("q coi % là ký tự thường, không phải wildcard", async () => {
    await createNote(pool, an, { title: "Giảm 50% phí" });
    const res = await request(app).get("/notes").query({ q: "%" }).set(auth(an));
    expect(titles(res)).toEqual(["Giảm 50% phí"]);
  });

  it("kết hợp nhiều bộ lọc", async () => {
    const res = await request(app).get("/notes").query({ tag: "work", pinned: "false" }).set(auth(an));
    expect(titles(res)).toEqual(["Báo cáo tuần"]);
  });

  it("tham số lạ trên query → 400", async () => {
    const res = await request(app).get("/notes").query({ userId: binh.id }).set(auth(an));
    expect(res.status).toBe(400);
    expect(res.body.error.details[0].field).toBe("userId");
  });

  it("user chưa có note → danh sách rỗng", async () => {
    const nobody = await createUser(pool);
    const res = await request(app).get("/notes").set(auth(nobody));
    expect(res.body).toEqual({ data: [], pageInfo: { limit: 20, hasMore: false, nextCursor: null } });
  });
});

describe("GET /notes — sắp xếp và phân trang", () => {
  it("mặc định mới nhất trước; sort=createdAt cũ nhất trước", async () => {
    const a = await createNote(pool, an, { createdAt: new Date("2026-01-01") });
    const b = await createNote(pool, an, { createdAt: new Date("2026-01-02") });
    const def = await request(app).get("/notes").set(auth(an));
    expect(def.body.data.map((n) => n.id)).toEqual([b.id, a.id]);
    const asc = await request(app).get("/notes").query({ sort: "createdAt" }).set(auth(an));
    expect(asc.body.data.map((n) => n.id)).toEqual([a.id, b.id]);
  });

  it("sort=-updatedAt đưa note vừa sửa lên đầu", async () => {
    const a = await createNote(pool, an, { createdAt: new Date("2026-01-01") });
    const b = await createNote(pool, an, { createdAt: new Date("2026-01-02") });
    await request(app).patch(`/notes/${a.id}`).set(auth(an)).send({ title: "Vừa sửa" });
    const res = await request(app).get("/notes").query({ sort: "-updatedAt" }).set(auth(an));
    expect(res.body.data.map((n) => n.id)).toEqual([a.id, b.id]);
  });

  it("sort=-title sắp xếp giảm dần", async () => {
    for (const title of ["Ba", "Cam", "An"]) await createNote(pool, an, { title });
    const res = await request(app).get("/notes").query({ sort: "-title" }).set(auth(an));
    expect(res.body.data.map((n) => n.title)).toEqual(["Cam", "Ba", "An"]);
  });

  it("cursor theo title (tăng dần) không lặp/sót kể cả khi trùng tiêu đề", async () => {
    for (const title of ["Trùng", "Trùng", "Trùng", "Alpha", "Zulu"]) await createNote(pool, an, { title });
    const seen = [];
    let cursor;
    for (let i = 0; i < 5; i++) {
      const res = await request(app).get("/notes").query({ sort: "title", limit: 2, ...(cursor && { cursor }) }).set(auth(an));
      seen.push(...res.body.data.map((n) => n.title));
      cursor = res.body.pageInfo.nextCursor;
      if (!cursor) break;
    }
    expect(seen).toEqual(["Alpha", "Trùng", "Trùng", "Trùng", "Zulu"]);
  });

  it("cursor theo createdAt vẫn đúng khi nhiều note có cùng thời điểm tạo", async () => {
    const same = new Date("2026-03-03T03:03:03.003Z");
    const ids = [];
    for (let i = 0; i < 4; i++) ids.push((await createNote(pool, an, { createdAt: same })).id);
    const seen = [];
    let cursor;
    do {
      const res = await request(app).get("/notes").query({ limit: 1, ...(cursor && { cursor }) }).set(auth(an));
      seen.push(...res.body.data.map((n) => n.id));
      cursor = res.body.pageInfo.nextCursor;
    } while (cursor);
    expect(seen).toHaveLength(4);
    expect(new Set(seen)).toEqual(new Set(ids));
  });

  it("limit mặc định là 20", async () => {
    for (let i = 0; i < 22; i++) await createNote(pool, an);
    const res = await request(app).get("/notes").set(auth(an));
    expect(res.body.data).toHaveLength(20);
    expect(res.body.pageInfo).toMatchObject({ limit: 20, hasMore: true });
  });

  it.each([["0"], ["-1"], ["abc"], ["1.5"]])("limit=%s không hợp lệ → 400", async (limit) => {
    const res = await request(app).get("/notes").query({ limit }).set(auth(an));
    expect(res.status).toBe(400);
  });

  it("cursor dùng với sort khác → 400 INVALID_CURSOR", async () => {
    for (let i = 0; i < 3; i++) await createNote(pool, an);
    const p1 = await request(app).get("/notes").query({ limit: 1 }).set(auth(an));
    const res = await request(app).get("/notes").query({ limit: 1, sort: "title", cursor: p1.body.pageInfo.nextCursor }).set(auth(an));
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("INVALID_CURSOR");
  });

  it("cursor có giá trị thời gian hoặc id sai → 400", async () => {
    const enc = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
    const badTime = enc({ s: "-createdAt", v: "khong-phai-ngay", id: UNKNOWN_ID });
    const badId = enc({ s: "-createdAt", v: new Date().toISOString(), id: "abc" });
    for (const cursor of [badTime, badId]) {
      const res = await request(app).get("/notes").query({ cursor }).set(auth(an));
      expect(res.status).toBe(400);
    }
  });
});

describe("PATCH /notes/:id — business logic", () => {
  it("cập nhật từng phần, giữ nguyên các trường còn lại và createdAt", async () => {
    const note = await createNote(pool, an, { title: "Giữ", content: "Giữ nội dung", tags: ["a"], createdAt: new Date("2026-01-01") });
    const res = await request(app).patch(`/notes/${note.id}`).set(auth(an)).send({ pinned: true });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ title: "Giữ", content: "Giữ nội dung", tags: ["a"], pinned: true });
    expect(res.body.createdAt).toBe(note.created_at.toISOString());
    expect(new Date(res.body.updatedAt).getTime()).toBeGreaterThan(note.updated_at.getTime());
  });

  it("sửa được title, content, tags cùng lúc (chuẩn hóa tag)", async () => {
    const note = await createNote(pool, an);
    const res = await request(app).patch(`/notes/${note.id}`).set(auth(an)).send({ title: " Mới ", content: "ND mới", tags: ["X"] });
    expect(res.body).toMatchObject({ title: "Mới", content: "ND mới", tags: ["x"] });
  });

  it("bỏ qua userId trong body: note vẫn thuộc chủ cũ", async () => {
    const note = await createNote(pool, an);
    const res = await request(app).patch(`/notes/${note.id}`).set(auth(an)).send({ title: "Sửa", userId: binh.id });
    expect(res.status).toBe(200);
    expect((await getRow(note.id)).user_id).toBe(an.id);
  });

  it.each([
    ["body rỗng", {}],
    ["chỉ có trường lạ", { userId: "x" }],
    ["title rỗng", { title: "" }],
    ["title quá dài", { title: "a".repeat(121) }],
    ["tags sai kiểu", { tags: "work" }],
    ["pinned sai kiểu", { pinned: "true" }],
  ])("trả 400: %s và không đổi dữ liệu", async (_n, body) => {
    const note = await createNote(pool, an);
    const res = await request(app).patch(`/notes/${note.id}`).set(auth(an)).send(body);
    expect(res.status).toBe(400);
    expect(await getRow(note.id)).toEqual(note);
  });

  it("UUID không tồn tại → 404", async () => {
    const res = await request(app).patch(`/notes/${UNKNOWN_ID}`).set(auth(an)).send({ title: "x" });
    expect(res.status).toBe(404);
  });
});

describe("DELETE /notes/:id — business logic", () => {
  it("xóa lần hai → 404", async () => {
    const note = await createNote(pool, an);
    expect((await request(app).delete(`/notes/${note.id}`).set(auth(an))).status).toBe(204);
    expect((await request(app).delete(`/notes/${note.id}`).set(auth(an))).status).toBe(404);
  });

  it.each([["UUID không tồn tại", UNKNOWN_ID], ["id không phải UUID", "abc"]])("%s → 404", async (_n, id) => {
    expect((await request(app).delete(`/notes/${id}`).set(auth(an))).status).toBe(404);
  });

  it("xóa user thì toàn bộ note của user đó bị xóa theo (ON DELETE CASCADE)", async () => {
    await createNote(pool, an);
    const keep = await createNote(pool, binh);
    await pool.query("DELETE FROM users WHERE id = $1", [an.id]);
    const rows = (await pool.query("SELECT id FROM notes")).rows;
    expect(rows.map((r) => r.id)).toEqual([keep.id]);
  });
});

describe("ghim / bỏ ghim — PUT|DELETE /notes/:id/pin", () => {
  it("PUT ghim, DELETE bỏ ghim, và cập nhật updatedAt", async () => {
    const note = await createNote(pool, an, { createdAt: new Date("2026-01-01") });
    const pin = await request(app).put(`/notes/${note.id}/pin`).set(auth(an));
    expect(pin.status).toBe(200);
    expect(pin.body.pinned).toBe(true);
    expect(new Date(pin.body.updatedAt).getTime()).toBeGreaterThan(note.updated_at.getTime());

    const unpin = await request(app).delete(`/notes/${note.id}/pin`).set(auth(an));
    expect(unpin.status).toBe(200);
    expect(unpin.body.pinned).toBe(false);
  });

  it("ghim lặp lại vẫn thành công (idempotent)", async () => {
    const note = await createNote(pool, an, { pinned: true });
    const res = await request(app).put(`/notes/${note.id}/pin`).set(auth(an));
    expect(res.status).toBe(200);
    expect(res.body.pinned).toBe(true);
  });

  it("user khác ghim/bỏ ghim → 404 và dữ liệu giữ nguyên", async () => {
    const note = await createNote(pool, an, { pinned: false });
    expect((await request(app).put(`/notes/${note.id}/pin`).set(auth(binh))).status).toBe(404);
    expect(await getRow(note.id)).toEqual(note);

    const pinned = await createNote(pool, an, { pinned: true });
    expect((await request(app).delete(`/notes/${pinned.id}/pin`).set(auth(binh))).status).toBe(404);
    expect(await getRow(pinned.id)).toEqual(pinned);
  });

  it.each([["UUID không tồn tại", UNKNOWN_ID], ["id không phải UUID", "abc"]])("%s → 404", async (_n, id) => {
    expect((await request(app).put(`/notes/${id}/pin`).set(auth(an))).status).toBe(404);
  });
});

describe("route chung", () => {
  it("đường dẫn không tồn tại → 404 dạng JSON", async () => {
    const res = await request(app).get("/khong-co-route");
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("NOT_FOUND");
  });

  it("phục vụ giao diện tại /", async () => {
    const res = await request(app).get("/");
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toMatch(/html/);
  });
});
