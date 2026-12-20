const { test, expect } = require("@playwright/test");
const { registerUser, login } = require("./helpers");

test("sai mật khẩu → hiện lỗi và không vào được trang ghi chú", async ({ page, request }) => {
  const account = await registerUser(request);

  await page.goto("/");
  await login(page, { email: account.email, password: "sai-mat-khau-123" });

  await expect(page.getByRole("alert")).toHaveText("Email hoặc mật khẩu không đúng");
  await expect(page.getByRole("heading", { name: "Ghi chú của tôi" })).toBeHidden();
});

test("note vẫn còn sau khi tải lại trang; đăng xuất rồi người khác đăng nhập không thấy note đó", async ({ page, request }) => {
  const owner = await registerUser(request, "owner");
  const other = await registerUser(request, "other");
  const title = `Riêng tư ${Date.now()}`;

  // Chủ sở hữu tạo note
  await page.goto("/");
  await login(page, owner);
  await page.getByLabel("Tiêu đề").fill(title);
  await page.getByRole("button", { name: "Thêm ghi chú" }).click();
  const list = page.getByRole("list", { name: "Danh sách ghi chú" });
  await expect(list.getByRole("listitem").filter({ hasText: title })).toBeVisible();

  // Tải lại trang: phiên đăng nhập và dữ liệu vẫn còn
  await page.reload();
  await expect(page.getByRole("heading", { name: "Ghi chú của tôi" })).toBeVisible();
  await expect(list.getByRole("listitem").filter({ hasText: title })).toBeVisible();

  // Đăng xuất → quay về form đăng nhập
  await page.getByRole("button", { name: "Đăng xuất" }).click();
  await expect(page.getByRole("heading", { name: "Đăng nhập" })).toBeVisible();

  // User khác đăng nhập: không thấy note của chủ sở hữu
  await login(page, other);
  await expect(page.getByRole("heading", { name: "Ghi chú của tôi" })).toBeVisible();
  await expect(page.getByText("Chưa có ghi chú nào.")).toBeVisible();
  await expect(list.getByRole("listitem").filter({ hasText: title })).toHaveCount(0);
});
