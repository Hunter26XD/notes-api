// API ghi chú học tập — Express 5 + zod
const crypto = require("crypto");
const express = require("express");
const { z } = require("zod");

const app = express();
app.use(express.json({ limit: "64kb" }));

// ---------- Xác thực giả (token cố định) ----------
const USERS_BY_TOKEN = {
  "token-an": { id: 1, name: "An" },
  "token-binh": { id: 2, name: "Bình" },
};

// ---------- Lỗi chuẩn hóa ----------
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

// Các trường gốc, KHÔNG có giá trị mặc định (dùng chung cho tạo mới và sửa)
const fields = {
  title: z.string({ message: "title phải là chuỗi" }).trim().min(1, "Tiêu đề không được rỗng").max(120, "Tiêu đề tối đa 120 ký tự"),
  content: z.string({ message: "content phải là chuỗi" }).max(10000, "Nội dung tối đa 10.000 ký tự"),
  tags: z.array(tag, { message: "tags phải là mảng" }).max(5, "Tối đa 5 tag"),
  pinned: z.boolean({ message: "pinned phải là true hoặc false" }),
};

// Tạo mới: title bắt buộc, các trường còn lại có mặc định.
// .strict(): trường thừa (userId, id, createdAt...) bị từ chối bằng lỗi 400
const createNoteSchema = z
  .object({
    title: fields.title,
    content: fields.content.default(""),
    tags: fields.tags.default([]),
    pinned: fields.pinned.default(false),
  })
  .strict();

// Sửa một phần: mọi trường tùy chọn, KHÔNG có mặc định (trường không gửi thì giữ nguyên),
// nhưng phải có ít nhất một trường
const updateNoteSchema = z
  .object(fields)
  .partial()
  .strict()
  .refine((o) => Object.keys(o).length > 0, { message: "Cần ít nhất một trường để cập nhật" });

const SORT_VALUES = ["createdAt", "-createdAt", "updatedAt", "-updatedAt", "title", "-title"];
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

// ---------- "Database" trong bộ nhớ ----------
const notes = []; // { id, userId, title, content, tags, pinned, createdAt, updatedAt }

// userId KHÔNG bao giờ được trả ra ngoài
const toDto = ({ userId, ...rest }) => rest;

// Mọi truy vấn đều bị ràng buộc theo userId lấy từ token
const findOwned = (userId, id) => notes.find((n) => n.id === id && n.userId === userId);

// ---------- Middleware xác thực: deny by default ----------
app.use((req, res, next) => {
  const [scheme, token] = (req.get("Authorization") || "").split(" ");
  const user = scheme === "Bearer" ? USERS_BY_TOKEN[token] : undefined;
  if (!user) return next(new ApiError(401, "UNAUTHORIZED", "Chưa đăng nhập hoặc token không hợp lệ"));
  req.user = user;
  next();
});

// ---------- Cursor pagination (keyset) ----------
const encodeCursor = (obj) => Buffer.from(JSON.stringify(obj)).toString("base64url");
function decodeCursor(str, sort) {
  try {
    const c = JSON.parse(Buffer.from(str, "base64url").toString("utf8"));
    if (c.s !== sort || typeof c.v !== "string" || typeof c.id !== "string") throw new Error();
    return c;
  } catch {
    throw new ApiError(400, "INVALID_CURSOR", "Cursor không hợp lệ hoặc không khớp với tham số sort");
  }
}

const sortKey = (note, field) => (field === "title" ? note.title.toLowerCase() : note[field]);
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// ---------- Routes ----------
app.post("/notes", (req, res) => {
  const body = parse(createNoteSchema, req.body ?? {});
  const now = new Date().toISOString();
  const note = { id: crypto.randomUUID(), userId: req.user.id, ...body, createdAt: now, updatedAt: now };
  notes.push(note);
  res.status(201).json(toDto(note));
});

app.get("/notes", (req, res) => {
  const { tag: tagFilter, pinned, q, sort, limit, cursor } = parse(listQuerySchema, req.query);
  const desc = sort.startsWith("-");
  const field = desc ? sort.slice(1) : sort;
  const dir = desc ? -1 : 1;

  let items = notes.filter((n) => n.userId === req.user.id);
  if (tagFilter) items = items.filter((n) => n.tags.includes(tagFilter));
  if (pinned !== undefined) items = items.filter((n) => n.pinned === pinned);
  if (q) items = items.filter((n) => n.title.toLowerCase().includes(q.toLowerCase()));

  // Thứ tự ổn định: (giá trị sắp xếp, id) để cursor không bỏ sót hay lặp bản ghi
  const order = (a, b) => dir * (cmp(sortKey(a, field), sortKey(b, field)) || cmp(a.id, b.id));
  items.sort(order);

  if (cursor) {
    const c = decodeCursor(cursor, sort);
    items = items.filter((n) => dir * (cmp(sortKey(n, field), c.v) || cmp(n.id, c.id)) > 0);
  }

  const page = items.slice(0, limit);
  const hasMore = items.length > limit;
  const last = page[page.length - 1];
  res.json({
    data: page.map(toDto),
    pageInfo: {
      limit,
      hasMore,
      nextCursor: hasMore && last ? encodeCursor({ s: sort, v: sortKey(last, field), id: last.id }) : null,
    },
  });
});

app.get("/notes/:id", (req, res) => {
  const note = findOwned(req.user.id, req.params.id);
  if (!note) throw new ApiError(404, "NOT_FOUND", "Không tìm thấy ghi chú");
  res.json(toDto(note));
});

app.patch("/notes/:id", (req, res) => {
  const changes = parse(updateNoteSchema, req.body ?? {});
  const note = findOwned(req.user.id, req.params.id);
  if (!note) throw new ApiError(404, "NOT_FOUND", "Không tìm thấy ghi chú");
  Object.assign(note, changes, { updatedAt: new Date().toISOString() });
  res.json(toDto(note));
});

app.delete("/notes/:id", (req, res) => {
  const i = notes.findIndex((n) => n.id === req.params.id && n.userId === req.user.id);
  if (i === -1) throw new ApiError(404, "NOT_FOUND", "Không tìm thấy ghi chú");
  notes.splice(i, 1);
  res.status(204).end();
});

// Ghim / bỏ ghim: idempotent (gọi nhiều lần vẫn cho cùng kết quả)
const setPinned = (value) => (req, res) => {
  const note = findOwned(req.user.id, req.params.id);
  if (!note) throw new ApiError(404, "NOT_FOUND", "Không tìm thấy ghi chú");
  note.pinned = value;
  note.updatedAt = new Date().toISOString();
  res.json(toDto(note));
};
app.put("/notes/:id/pin", setPinned(true));
app.delete("/notes/:id/pin", setPinned(false));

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

const PORT = process.env.PORT || 3000;
if (require.main === module) {
  app.listen(PORT, () => console.log(`Notes API chạy tại http://localhost:${PORT}`));
}
module.exports = app;
