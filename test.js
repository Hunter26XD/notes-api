// Chạy khi server đang bật:  node test.js
const BASE = process.env.BASE || "http://localhost:3000";
const AN = { Authorization: "Bearer token-an", "Content-Type": "application/json" };
const BINH = { Authorization: "Bearer token-binh", "Content-Type": "application/json" };

async function call(label, method, path, { headers = AN, body, raw } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers,
    body: raw !== undefined ? raw : body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  console.log(`\n### ${label}\n${method} ${path} -> ${res.status}`);
  if (text) console.log(JSON.stringify(JSON.parse(text), null, 2));
  return text ? JSON.parse(text) : null;
}

(async () => {
  const n1 = await call("Tạo note (201)", "POST", "/notes", {
    body: { title: "Học JWT", content: "HS256, HMAC", tags: ["Security", "jwt"], pinned: true },
  });
  for (const t of ["Học SQL", "Học Docker", "Ôn Express", "Đọc RFC 7519"]) {
    await call(`Tạo "${t}"`, "POST", "/notes", { body: { title: t, tags: t.includes("SQL") ? ["db"] : [] } });
  }
  const id = n1.id;

  await call("Xem chi tiết (200)", "GET", `/notes/${id}`);
  await call("Sửa một phần (200)", "PATCH", `/notes/${id}`, { body: { content: "Cập nhật nội dung" } });
  await call("Bỏ ghim (200)", "DELETE", `/notes/${id}/pin`);
  await call("Ghim lại (200)", "PUT", `/notes/${id}/pin`);

  await call("Lọc ?tag=jwt", "GET", "/notes?tag=jwt");
  await call("Lọc ?pinned=true", "GET", "/notes?pinned=true");
  await call("Tìm ?q=docker", "GET", "/notes?q=docker");

  const p1 = await call("Trang 1: ?sort=title&limit=2", "GET", "/notes?sort=title&limit=2");
  const p2 = await call("Trang 2 (dùng nextCursor)", "GET", `/notes?sort=title&limit=2&cursor=${p1.pageInfo.nextCursor}`);
  await call("Trang 3 (dùng nextCursor)", "GET", `/notes?sort=title&limit=2&cursor=${p2.pageInfo.nextCursor}`);

  console.log("\n================ CÁC TRƯỜNG HỢP LỖI ================");
  await call("400 - body không hợp lệ", "POST", "/notes", {
    body: { title: "", tags: ["a", "b", "c", "d", "e", "f"], content: 123 },
  });
  await call("400 - trường thừa (userId, id)", "POST", "/notes", { body: { title: "Hack", userId: 2, id: "x" } });
  await call("400 - JSON hỏng", "POST", "/notes", { raw: '{"title": ' });
  await call("404 - note của người khác (Bình xem note của An)", "GET", `/notes/${id}`, { headers: BINH });
  await call("404 - Bình sửa note của An", "PATCH", `/notes/${id}`, { headers: BINH, body: { title: "Sửa trộm" } });
  await call("404 - Bình xóa note của An", "DELETE", `/notes/${id}`, { headers: BINH });
  await call("400 - ?sort=password", "GET", "/notes?sort=password");
  await call("400 - ?limit=999", "GET", "/notes?limit=999");
  await call("400 - cursor giả", "GET", "/notes?cursor=abc");
  await call("401 - không có token", "GET", "/notes", { headers: {} });
  await call("Danh sách của Bình (rỗng, không thấy note của An)", "GET", "/notes", { headers: BINH });
  await call("Xóa note (204)", "DELETE", `/notes/${id}`);
})();
