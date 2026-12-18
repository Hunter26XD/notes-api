import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: true, // describe/it/expect dùng trực tiếp, test file viết bằng CommonJS
    include: ["tests/**/*.test.js"],
    globalSetup: ["tests/global-setup.js"],
    fileParallelism: false, // các file test dùng chung một DB nên chạy lần lượt
    testTimeout: 15000,
  },
});
