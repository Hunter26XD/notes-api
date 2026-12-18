# Notes API — Integration test, E2E test & CI

API ghi chú (Express 5 + Postgres) với đăng nhập JWT, giao diện web nhỏ và bộ test tự động.

## Cấu trúc

```
src/app.js            Express app (createApp({ pool }))
src/migrate.js        Runner migration + tạo DB nếu chưa có
migrations/*.sql      Schema
public/index.html     UI (đăng nhập, tạo/xóa ghi chú)
tests/                Integration test (Vitest + Supertest)
tests/helpers/        env guard (*_test), db reset, factories createUser/createNote
e2e/notes.spec.js     E2E Playwright
.github/workflows/    CI chạy cả hai loại test trên mỗi Pull Request
```

## Chạy local

```bash
docker compose up -d                    # Postgres (cổng 5432)
npm install

# Integration test: tự tạo DB notes_test + chạy migration (tests/global-setup.js)
npm run test:integration

# E2E: tự khởi động app trên DB notes_test
npx playwright install chromium
npm run test:e2e
```

Đổi DB test bằng `TEST_DATABASE_URL`. Tên database **bắt buộc kết thúc bằng `_test`**,
nếu không test từ chối chạy (tránh `TRUNCATE` nhầm DB dev).

## Chạy app

```bash
export DATABASE_URL=postgresql://postgres:postgres@localhost:5432/notes_dev
export JWT_SECRET=...
npm start
```

## Endpoint

| Method | Path | Ghi chú |
| --- | --- | --- |
| POST | /auth/register, /auth/login | trả `{ user, token }` |
| POST | /notes | `userId` luôn lấy từ token; trường lạ trong body bị bỏ qua |
| GET | /notes | `?sort=&limit=&cursor=&tag=&pinned=&q=` |
| GET/PATCH/DELETE | /notes/:id | note của người khác → 404 |
| PUT/DELETE | /notes/:id/pin | ghim / bỏ ghim |
