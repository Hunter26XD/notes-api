// API ghi chú — Express 5 + zod + Postgres
const path = require("path");
const express = require("express");
const { z } = require("zod");
const { hashPassword, verifyPassword, signToken, verifyToken } = require("./auth");

class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

// ---------- Schema validate ----------
const tag = z.string().trim().min(1, "Tag không được rỗng").max(20, "Tag tối đa 20 ký tự").toLowerCase();

const fields = {
  title: z.string({ message: "title phải là chuỗi" }).trim().min(1, "Tiêu đề không được rỗng").max(120, "Tiêu đề tối đa 120 ký tự"),
  content: z.string({ message: "content phải là chuỗi" }).max(10000, "Nội dung tối đa 10.000 ký tự"),
  tags: z.array(tag, { message: "tags phải là mảng" }).max(5, "Tối đa 5 tag"),
  pinned: z.boolean({ message: "pinned phải là true hoặc false" }),
};

// Trường lạ (userId, id, createdAt...) bị BỎ QUA (zod mặc định loại khỏi kết quả),
// nên client không thể giả mạo chủ sở hữu: userId luôn lấy từ token.
const createNoteSchema = z.object({
  title: fields.title,
  content: fields.content.default(""),
  tags: fields.tags.default([]),
  pinned: fields.pinned.default(false),
});

const updateNoteSchema = z
  .object(fields)
  .partial()
  .refine((o) => Object.values(o).some((v) => v !== undefined), { message: "Cần ít nhất một trường để cập nhật" });

const SORT_COLUMNS = {
  createdAt: { expr: "created_at", time: true },
  updatedAt: { expr: "updated_at", time: true },
  title: { expr: "lower(title)", time: false },
};
const SORT_VALUES = Object.keys(SORT_COLUMNS).flatMap((k) => [k, `-${k}`]);

const listQuerySchema = z
  .object({
    tag: tag.optional(),
    pinned: z.enum(["true", "false"], { message: "pinned chỉ nhận true hoặc false" }).transform((v) => v === "true").optional(),
    q: z.string().trim().min(1).max(100, "q tối đa 100 ký tự").optional(),
    sort: z.enum(SORT_VALUES, { message: `sort chỉ nhận: ${SORT_VALUES.join(", ")}` }).default("-createdAt"),
    limit: z.coerce.number({ message: "limit phải là số" }).int("limit phải là số nguyên")
      .min(1, "limit tối thiểu 1").max(50, "limit tối đa 50").default(20),
    cursor: z.string().max(500).optional(),
  })
  .strict();

const registerSchema = z.object({
  email: z.string({ message: "email phải là chuỗi" }).trim().toLowerCase().email("Email không hợp lệ").max(254),
  name: z.string().trim().max(80).default(""),
  password: z.string({ message: "password phải là chuỗi" }).min(8, "Mật khẩu tối thiểu 8 ký tự").max(200),
});

const loginSchema = z.object({
  email: z.string({ message: "email phải là chuỗi" }).trim().toLowerCase(),
  password: z.string({ message: "password phải là chuỗi" }),
});

function parse(schema, data) {
  const result = schema.safeParse(data);
  if (result.success) return result.data;
  const details = [];
  for (const issue of result.error.issues) {
    if (issue.code === "unrecognized_keys") {
      for (const key of issue.keys) details.push({ field: key, message: "Trường không được phép" });
    } else {
      details.push({ field: issue.path.join(".") || "(body)", message: issue.message });
    }
  }
  throw new ApiError(400, "VALIDATION_ERROR", "Dữ liệu không hợp lệ", details);
}

// ---------- Helpers ----------
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (s) => typeof s === "string" && UUID_RE.test(s);
const notFound = () => new ApiError(404, "NOT_FOUND", "Không tìm thấy ghi chú");

// userId KHÔNG bao giờ được trả ra ngoài
const toDto = (r) => ({
  id: r.id,
  title: r.title,
  content: r.content,
  tags: r.tags,
  pinned: r.pinned,
  createdAt: r.created_at.toISOString(),
  updatedAt: r.updated_at.toISOString(),
});

const encodeCursor = (obj) => Buffer.from(JSON.stringify(obj)).toString("base64url");
function decodeCursor(str, sort) {
  try {
    const c = JSON.parse(Buffer.from(str, "base64url").toString("utf8"));
    const col = SORT_COLUMNS[sort.replace(/^-/, "")];
    if (c.s !== sort || typeof c.v !== "string" || !isUuid(c.id)) throw new Error();
    if (col.time && Number.isNaN(Date.parse(c.v))) throw new Error();
    return c;
  } catch {
    throw new ApiError(400, "INVALID_CURSOR", "Cursor không hợp lệ hoặc không khớp với tham số sort");
  }
}

function createApp({ pool, jwtSecret = process.env.JWT_SECRET || "dev-secret-chi-dung-khi-test" }) {
  if (process.env.NODE_ENV === "production" && jwtSecret === "dev-secret-chi-dung-khi-test") {
    throw new Error("Phải đặt JWT_SECRET khi chạy production");
  }
  const app = express();
  app.use(express.json({ limit: "64kb" }));
  app.use(express.static(path.join(__dirname, "..", "public")));

  // ---------- Auth ----------
  const publicUser = (u) => ({ id: u.id, email: u.email, name: u.name });

  app.post("/auth/register", async (req, res) => {
    const { email, name, password } = parse(registerSchema, req.body ?? {});
    try {
      const { rows } = await pool.query(
        "INSERT INTO users (email, name, password_hash) VALUES ($1, $2, $3) RETURNING id, email, name",
        [email, name, hashPassword(password)]
      );
      res.status(201).json({ user: publicUser(rows[0]), token: signToken(rows[0].id, jwtSecret) });
    } catch (err) {
      if (err.code === "23505") throw new ApiError(409, "EMAIL_TAKEN", "Email đã được đăng ký");
      throw err;
    }
  });

  app.post("/auth/login", async (req, res) => {
    const { email, password } = parse(loginSchema, req.body ?? {});
    const { rows } = await pool.query("SELECT * FROM users WHERE email = $1", [email]);
    const user = rows[0];
    if (!user || !verifyPassword(password, user.password_hash)) {
      throw new ApiError(401, "INVALID_CREDENTIALS", "Email hoặc mật khẩu không đúng");
    }
    res.json({ user: publicUser(user), token: signToken(user.id, jwtSecret) });
  });

  // Middleware xác thực: deny by default cho mọi route /notes
  const requireAuth = async (req, res, next) => {
    const [scheme, token] = (req.get("Authorization") || "").split(" ");
    if (scheme !== "Bearer" || !token) throw new ApiError(401, "UNAUTHORIZED", "Chưa đăng nhập hoặc token không hợp lệ");
    let payload;
    try {
      payload = verifyToken(token, jwtSecret);
    } catch {
      throw new ApiError(401, "UNAUTHORIZED", "Chưa đăng nhập hoặc token không hợp lệ");
    }
    if (!isUuid(payload.sub)) throw new ApiError(401, "UNAUTHORIZED", "Token không hợp lệ");
    const { rows } = await pool.query("SELECT id, email, name FROM users WHERE id = $1", [payload.sub]);
    if (!rows[0]) throw new ApiError(401, "UNAUTHORIZED", "Tài khoản không tồn tại");
    req.user = rows[0];
    next();
  };

  // ---------- Notes ----------
  const notes = express.Router();
  notes.use(requireAuth);

  notes.post("/", async (req, res) => {
    const body = parse(createNoteSchema, req.body ?? {});
    const now = new Date();
    const { rows } = await pool.query(
      `INSERT INTO notes (user_id, title, content, tags, pinned, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $6) RETURNING *`,
      [req.user.id, body.title, body.content, body.tags, body.pinned, now]
    );
    res.status(201).json(toDto(rows[0]));
  });

  notes.get("/", async (req, res) => {
    const { tag: tagFilter, pinned, q, sort, limit, cursor } = parse(listQuerySchema, req.query);
    const desc = sort.startsWith("-");
    const col = SORT_COLUMNS[desc ? sort.slice(1) : sort];
    const dir = desc ? "DESC" : "ASC";

    const params = [req.user.id];
    const where = ["user_id = $1"];
    const add = (value) => (params.push(value), `$${params.length}`);

    if (tagFilter) where.push(`${add(tagFilter)} = ANY(tags)`);
    if (pinned !== undefined) where.push(`pinned = ${add(pinned)}`);
    if (q) where.push(`position(lower(${add(q)}) in lower(title)) > 0`);
    if (cursor) {
      const c = decodeCursor(cursor, sort);
      const v = add(c.v);
      const id = add(c.id);
      where.push(`(${col.expr}, id) ${desc ? "<" : ">"} (${col.time ? `${v}::timestamptz` : v}, ${id}::uuid)`);
    }

    const { rows } = await pool.query(
      `SELECT *, ${col.expr} AS sort_value FROM notes WHERE ${where.join(" AND ")}
       ORDER BY ${col.expr} ${dir}, id ${dir} LIMIT ${Number(limit) + 1}`,
      params
    );
    const hasMore = rows.length > limit;
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    const cursorValue = last && (col.time ? last.sort_value.toISOString() : last.sort_value);
    res.json({
      data: page.map(toDto),
      pageInfo: {
        limit,
        hasMore,
        nextCursor: hasMore && last ? encodeCursor({ s: sort, v: cursorValue, id: last.id }) : null,
      },
    });
  });

  notes.get("/:id", async (req, res) => {
    if (!isUuid(req.params.id)) throw notFound();
    const { rows } = await pool.query("SELECT * FROM notes WHERE id = $1 AND user_id = $2", [req.params.id, req.user.id]);
    if (!rows[0]) throw notFound();
    res.json(toDto(rows[0]));
  });

  const COLUMN_OF = { title: "title", content: "content", tags: "tags", pinned: "pinned" };
  notes.patch("/:id", async (req, res) => {
    const changes = parse(updateNoteSchema, req.body ?? {});
    if (!isUuid(req.params.id)) throw notFound();
    const params = [];
    const sets = [];
    for (const [key, column] of Object.entries(COLUMN_OF)) {
      if (changes[key] !== undefined) {
        params.push(changes[key]);
        sets.push(`${column} = $${params.length}`);
      }
    }
    params.push(new Date());
    sets.push(`updated_at = $${params.length}`);
    params.push(req.params.id, req.user.id);
    const { rows } = await pool.query(
      `UPDATE notes SET ${sets.join(", ")} WHERE id = $${params.length - 1} AND user_id = $${params.length} RETURNING *`,
      params
    );
    if (!rows[0]) throw notFound();
    res.json(toDto(rows[0]));
  });

  notes.delete("/:id", async (req, res) => {
    if (!isUuid(req.params.id)) throw notFound();
    const { rowCount } = await pool.query("DELETE FROM notes WHERE id = $1 AND user_id = $2", [req.params.id, req.user.id]);
    if (!rowCount) throw notFound();
    res.status(204).end();
  });

  const setPinned = (value) => async (req, res) => {
    if (!isUuid(req.params.id)) throw notFound();
    const { rows } = await pool.query(
      "UPDATE notes SET pinned = $1, updated_at = $2 WHERE id = $3 AND user_id = $4 RETURNING *",
      [value, new Date(), req.params.id, req.user.id]
    );
    if (!rows[0]) throw notFound();
    res.json(toDto(rows[0]));
  };
  notes.put("/:id/pin", setPinned(true));
  notes.delete("/:id/pin", setPinned(false));

  app.use("/notes", notes);

  // ---------- 404 & error handler ----------
  app.use((req, res, next) => next(new ApiError(404, "NOT_FOUND", "Không tìm thấy")));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    let e = err;
    if (err.type === "entity.parse.failed") e = new ApiError(400, "INVALID_JSON", "Body không phải JSON hợp lệ");
    else if (err.type === "entity.too.large") e = new ApiError(413, "PAYLOAD_TOO_LARGE", "Body quá lớn");

    if (!(e instanceof ApiError)) {
      console.error("[ERROR]", err.stack);
      e = new ApiError(500, "INTERNAL_ERROR", "Đã có lỗi xảy ra, vui lòng thử lại sau");
    }
    const body = { error: { code: e.code, message: e.message } };
    if (e.details) body.error.details = e.details;
    res.status(e.status).json(body);
  });

  return app;
}

module.exports = { createApp };
