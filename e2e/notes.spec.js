const { test, expect } = require("@playwright/test");

test("đăng nhập → tạo note → thấy trong danh sách → xóa → note biến mất", async ({ page, request }) => {
  // Chuẩn bị tài khoản qua API (email duy nhất mỗi lần chạy nên test độc lập, không cần dọn DB)
  const email = `e2e-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  const password = "matkhau-e2e-123";
  const registered = await request.post("/auth/register", { data: { email, name: "E2E", password } });
  expect(registered.status()).toBe(201);

  const title = `Ghi chú E2E ${Date.now()}`;

  // 1. Đăng nhập
  await page.goto("/");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Mật khẩu").fill(password);
  await page.getByRole("button", { name: "Đăng nhập" }).click();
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
