// Chạy MỘT lần trước toàn bộ test: tạo DB *_test nếu chưa có, rồi chạy migration.
const { createPool } = require("../src/db");
const { migrate, ensureDatabase } = require("../src/migrate");
const { testDatabaseUrl } = require("./helpers/env");

module.exports = async function globalSetup() {
  const url = testDatabaseUrl();
  await ensureDatabase(url);
  const pool = createPool(url);
  try {
    await migrate(pool);
  } finally {
    await pool.end();
  }
};
