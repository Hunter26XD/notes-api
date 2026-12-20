const jwt = require("jsonwebtoken");
const { hashPassword, verifyPassword, signToken, verifyToken } = require("../../src/auth");

describe("hashPassword / verifyPassword", () => {
  it("băm khác nhau mỗi lần (có salt) nhưng đều xác minh đúng", () => {
    const a = hashPassword("matkhau-123");
    const b = hashPassword("matkhau-123");
    expect(a).not.toBe(b);
    expect(a).not.toContain("matkhau-123");
    expect(verifyPassword("matkhau-123", a)).toBe(true);
    expect(verifyPassword("matkhau-123", b)).toBe(true);
  });

  it("sai mật khẩu → false", () => {
    expect(verifyPassword("sai", hashPassword("dung-mat-khau"))).toBe(false);
  });
});

describe("signToken / verifyToken", () => {
  it("token ký xong đọc lại được sub và có hạn dùng", () => {
    const payload = verifyToken(signToken("user-1", "s3cret"), "s3cret");
    expect(payload.sub).toBe("user-1");
    expect(payload.exp).toBeGreaterThan(payload.iat);
  });

  it("sai secret hoặc token hết hạn → ném lỗi", () => {
    expect(() => verifyToken(signToken("u", "a"), "b")).toThrow();
    const expired = jwt.sign({ sub: "u" }, "a", { expiresIn: -5 });
    expect(() => verifyToken(expired, "a")).toThrow(/expired/);
  });
});
