// Tạo tài khoản qua API (email duy nhất mỗi lần chạy nên các test độc lập, không cần dọn DB)
async function registerUser(request, label = "e2e") {
  const email = `${label}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  const password = "matkhau-e2e-123";
  const res = await request.post("/auth/register", { data: { email, name: label, password } });
  if (res.status() !== 201) throw new Error(`Đăng ký thất bại: ${res.status()}`);
  return { email, password };
}

async function login(page, { email, password }) {
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Mật khẩu").fill(password);
  await page.getByRole("button", { name: "Đăng nhập" }).click();
}

module.exports = { registerUser, login };
