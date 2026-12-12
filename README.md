# Notes API — Express 5 + zod

Framework: **Node.js + Express 5**, validate bằng **zod 4**. Dữ liệu lưu trong RAM (đủ cho bài tập).

## Chạy
```bash
npm install
npm start          # http://localhost:3000
npm test           # (terminal khác) chạy kịch bản kiểm thử, in log
```
Token giả: `token-an` (user 1), `token-binh` (user 2). Mọi route đều yêu cầu `Authorization: Bearer <token>`.

## 1. Endpoint

| Thao tác | Method + URL | Thành công |
|---|---|---|
| Tạo mới | `POST /notes` | **201** + note |
| Xem chi tiết | `GET /notes/:id` | **200** + note |
| Lấy danh sách | `GET /notes` | **200** + `{ data, pageInfo }` |
| Sửa một phần | `PATCH /notes/:id` | **200** + note |
| Xóa | `DELETE /notes/:id` | **204** (không có body) |
| Ghim | `PUT /notes/:id/pin` | **200** + note |
| Bỏ ghim | `DELETE /notes/:id/pin` | **200** + note |

Ghim/bỏ ghim là thao tác idempotent: gọi nhiều lần vẫn cho cùng kết quả. `id` là UUID nên không đoán được bằng cách tăng dần.

## 2. Schema validate (zod)

```js
const tag = z.string().trim().min(1).max(20).toLowerCase();

const fields = {                 // không có giá trị mặc định
  title:   z.string().trim().min(1).max(120),
  content: z.string().max(10000),
  tags:    z.array(tag).max(5),
  pinned:  z.boolean(),
};

// Tạo mới: title bắt buộc, còn lại có mặc định. .strict() -> trường thừa bị báo lỗi 400
const createNoteSchema = z.object({
  title:   fields.title,
  content: fields.content.default(""),
  tags:    fields.tags.default([]),
  pinned:  fields.pinned.default(false),
}).strict();

// Sửa một phần: mọi trường tùy chọn, KHÔNG có mặc định, cần ít nhất một trường
const updateNoteSchema = z.object(fields).partial().strict()
  .refine((o) => Object.keys(o).length > 0, { message: "Cần ít nhất một trường để cập nhật" });
```

- Chọn **báo lỗi** thay vì âm thầm loại bỏ trường thừa (`.strict()`): client biết ngay mình gửi sai, và các trường như `userId`, `id`, `createdAt` không thể lọt vào.
- Schema sửa **không được dùng lại giá trị mặc định** của schema tạo. Nếu dùng, `PATCH {"content":"..."}` sẽ vô tình reset `tags` về `[]` và `pinned` về `false`.
- `userId` được gán ở server từ token và **không bao giờ xuất hiện trong response**.

## 3. `GET /notes`

| Tham số | Quy tắc |
|---|---|
| `tag` | Lọc theo tag (không phân biệt hoa thường) |
| `pinned` | Chỉ nhận `true` hoặc `false` |
| `q` | Tìm trong `title`, không phân biệt hoa thường, tối đa 100 ký tự |
| `sort` | Chỉ nhận `createdAt`, `updatedAt`, `title`, thêm `-` phía trước để giảm dần; mặc định `-createdAt` |
| `limit` | Số nguyên 1–50, mặc định 20 |
| `cursor` | Chuỗi mờ (opaque) lấy từ `pageInfo.nextCursor` của trang trước |

Tham số lạ (ví dụ `?userId=2`) cũng bị từ chối bằng 400. Response:

```json
{
  "data": [ { "id": "...", "title": "...", "content": "...", "tags": [], "pinned": false, "createdAt": "...", "updatedAt": "..." } ],
  "pageInfo": { "limit": 20, "hasMore": true, "nextCursor": "eyJzIjoi..." }
}
```

**Cách hoạt động của cursor (keyset):** ghi chú luôn được sắp theo cặp `(giá trị sắp xếp, id)` để thứ tự ổn định kể cả khi nhiều note trùng `title` hoặc trùng thời gian. Cursor là base64url của `{ s: sort, v: giá trị của note cuối, id }`. Trang kế tiếp lấy các note đứng *sau* vị trí đó. Cursor giả hoặc cursor tạo với `sort` khác sẽ bị 400. Khi lật trang, client phải giữ nguyên các tham số `tag`, `pinned`, `q`, `sort`.

## 4. Cấu trúc response lỗi

Mọi lỗi đều có dạng:

```json
{ "error": { "code": "MÃ_LỖI", "message": "Thông báo cho người đọc", "details": [ { "field": "...", "message": "..." } ] } }
```
`details` chỉ có ở lỗi validate. Các mã lỗi: `VALIDATION_ERROR`, `INVALID_JSON`, `INVALID_CURSOR` (400), `UNAUTHORIZED` (401), `NOT_FOUND` (404), `PAYLOAD_TOO_LARGE` (413), `INTERNAL_ERROR` (500).

**Body không hợp lệ — `POST /notes` → 400**
```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Dữ liệu không hợp lệ",
    "details": [
      { "field": "title", "message": "Tiêu đề không được rỗng" },
      { "field": "content", "message": "content phải là chuỗi" },
      { "field": "tags", "message": "Tối đa 5 tag" }
    ]
  }
}
```

**Truy cập note của người khác — `GET /notes/:id` (Bình xem note của An) → 404**
```json
{ "error": { "code": "NOT_FOUND", "message": "Không tìm thấy ghi chú" } }
```
Trả 404 thay vì 403 để không tiết lộ note đó có tồn tại. Phản hồi giống hệt với note không có thật.

**Sắp xếp theo trường không cho phép — `GET /notes?sort=password` → 400**
```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Dữ liệu không hợp lệ",
    "details": [
      { "field": "sort", "message": "sort chỉ nhận: createdAt, -createdAt, updatedAt, -updatedAt, title, -title" }
    ]
  }
}
```

## 5. Giải thích

Mình chọn phân trang cursor vì offset phải đếm và bỏ qua `offset` dòng ở mỗi trang (chậm dần khi dữ liệu lớn), và khi người dùng thêm hoặc xóa note giữa hai lần lật trang thì offset sẽ làm lặp hoặc bỏ sót bản ghi; cursor neo vào vị trí của bản ghi cuối cùng nên luôn ổn định và có thể tận dụng chỉ mục. Mình không lấy `userId` từ body hay query string vì client có thể tự điền giá trị tùy ý, kẻ tấn công chỉ cần đổi `userId` để đọc hoặc sửa ghi chú của người khác (IDOR / mass assignment); danh tính chỉ được lấy từ token đã xác thực ở server, và mọi truy vấn đều bị ràng buộc theo `userId` đó.
