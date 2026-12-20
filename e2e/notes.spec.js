const { test, expect } = require("@playwright/test");
const { registerUser, login } = require("./helpers");

test("đăng nhập → tạo note → thấy trong danh sách → xóa → note biến mất", async ({ page, request }) => {
  // Chuẩn bị tài khoản qua API
  const account = await registerUser(request);

  const title = `Ghi chú E2E ${Date.now()}`;

  // 1. Đăng nhập
  await page.goto("/");
  await login(page, account);
  await expect(page.getByRole("heading", { name: "Ghi chú của tôi" })).toBeVisible();

  // 2. Tạo note mới
  await page.getByLabel("Tiêu đề").fill(title);
  await page.getByLabel("Nội dung").fill("Viết bằng Playwright");
  await page.getByRole("button", { name: "Thêm ghi chú" }).click();

  // 3. Note xuất hiện trong danh sách (web-first assertion tự chờ, không cần waitForTimeout)
  const list = page.getByRole("list", { name: "Danh sách ghi chú" });
  const item = list.getByRole("listitem").filter({ hasText: title });
  await expect(item).toBeVisible();

  // 4. Xóa note
  await item.getByRole("button", { name: /Xóa/ }).click();

  // 5. Xác nhận note biến mất
  await expect(list.getByRole("listitem").filter({ hasText: title })).toHaveCount(0);
  await expect(page.getByText("Chưa có ghi chú nào.")).toBeVisible();
});
