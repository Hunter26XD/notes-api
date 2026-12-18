const { defineConfig, devices } = require("@playwright/test");

const PORT = process.env.E2E_PORT || 3100;
const DATABASE_URL =
  process.env.TEST_DATABASE_URL || process.env.DATABASE_URL || "postgresql://postgres:postgres@localhost:5432/notes_test";

module.exports = defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  // Tự khởi động app (server.js tự tạo DB nếu thiếu và chạy migration) trên DB *_test
  webServer: {
    command: "node src/server.js",
    url: `http://localhost:${PORT}`,
    env: { PORT: String(PORT), DATABASE_URL, JWT_SECRET: "e2e-secret" },
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
});
