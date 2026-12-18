const { hashPassword, signToken } = require("../../src/auth");

const TEST_JWT_SECRET = process.env.JWT_SECRET || "dev-secret-chi-dung-khi-test";
let seq = 0;

/**
 * Tạo user thật trong DB. Trả về user kèm `token` (JWT hợp lệ) và `password` (bản rõ) để test đăng nhập.
 */
async function createUser(pool, overrides = {}) {
  const n = ++seq;
  const password = overrides.password ?? "matkhau-test-123";
  const email = (overrides.email ?? `user${n}-${Date.now()}@example.com`).toLowerCase();
  const name = overrides.name ?? `User ${n}`;
  const { rows } = await pool.query(
    "INSERT INTO users (email, name, password_hash) VALUES ($1, $2, $3) RETURNING id, email, name",
    [email, name, hashPassword(password)]
  );
  const user = rows[0];
  return { ...user, password, token: signToken(user.id, TEST_JWT_SECRET) };
}

/**
 * Tạo note thuộc về `owner` (object user hoặc userId).
 * `createdAt` có thể truyền vào để kiểm soát thứ tự sắp xếp.
 */
async function createNote(pool, owner, overrides = {}) {
  const n = ++seq;
  const userId = typeof owner === "string" ? owner : owner.id;
  const createdAt = overrides.createdAt ?? new Date(Date.now() + n); // tăng dần theo từng note
  const { rows } = await pool.query(
    `INSERT INTO notes (user_id, title, content, tags, pinned, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $6) RETURNING *`,
    [
      userId,
      overrides.title ?? `Ghi chú ${n}`,
      overrides.content ?? "Nội dung mẫu",
      overrides.tags ?? [],
      overrides.pinned ?? false,
      createdAt,
    ]
  );
  return rows[0];
}

module.exports = { createUser, createNote, TEST_JWT_SECRET };
