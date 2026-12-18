const { createPool } = require("../../src/db");
const { testDatabaseUrl } = require("./env");

const createTestPool = () => createPool(testDatabaseUrl());

// Dọn sạch dữ liệu giữa các test (giữ nguyên schema)
const resetDb = (pool) => pool.query("TRUNCATE notes, users RESTART IDENTITY CASCADE");

module.exports = { createTestPool, resetDb };
