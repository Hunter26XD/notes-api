import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: true, // describe/it/expect dùng trực tiếp, test file viết bằng CommonJS
    include: ["tests/**/*.test.js"],
    globalSetup: ["tests/global-setup.js"],
    fileParallelism: false, // các file test dùng chung một DB nên chạy lần lượt
    testTimeout: 15000,
    coverage: {
      provider: "v8",
      include: ["src/**"],
      exclude: ["src/server.js"], // điểm khởi động tiến trình, được E2E chạy thật
      reporter: ["text", "html"],
      thresholds: { lines: 90, statements: 90, functions: 90, branches: 85 },
    },
  },
});
