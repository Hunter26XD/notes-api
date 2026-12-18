// DB test RIÊNG: ưu tiên TEST_DATABASE_URL, sau đó DATABASE_URL (CI), cuối cùng là mặc định local.
// Tên database BẮT BUỘC kết thúc bằng `_test` để không bao giờ xóa nhầm dữ liệu dev/prod.
const DEFAULT_URL = "postgresql://postgres:postgres@localhost:5432/notes_test";

function testDatabaseUrl() {
  const url = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL || DEFAULT_URL;
  const dbName = decodeURIComponent(new URL(url).pathname.slice(1));
  if (!dbName.endsWith("_test")) {
    throw new Error(`Từ chối chạy test trên database "${dbName}": tên DB phải kết thúc bằng "_test"`);
  }
  return url;
}

module.exports = { testDatabaseUrl };
