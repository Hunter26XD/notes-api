#!/usr/bin/env bash
# Chạy khi server đang bật:  bash curl-demo.sh
# Chỉ cần curl. Nếu máy có jq thì JSON được in gọn hơn; không có jq vẫn chạy bình thường.
BASE=${BASE:-http://localhost:3000}
AN="Authorization: Bearer token-an"
BINH="Authorization: Bearer token-binh"
J="Content-Type: application/json"

run() {
  echo; echo "\$ curl $*"
  out=$(curl -s -w $'\n%{http_code}' "$@")
  code="${out##*$'\n'}"
  body="${out%$'\n'*}"
  if [ -n "$body" ] && [ "$body" != "$out" ]; then
    if command -v jq >/dev/null; then echo "$body" | jq -c .; else echo "$body"; fi
  fi
  echo "-> HTTP $code"
}

echo "===== 1. Tạo note (201) ====="
RESP=$(curl -s -X POST $BASE/notes -H "$AN" -H "$J" -d '{"title":"Học JWT","content":"HS256 dùng HMAC","tags":["Security","jwt"],"pinned":true}')
ID=$(echo "$RESP" | sed -E 's/.*"id":"([^"]+)".*/\1/')
run -X POST $BASE/notes -H "$AN" -H "$J" -d '{"title":"Học JWT 2","content":"HS256 dùng HMAC","tags":["Security","jwt"],"pinned":true}'
run -X POST $BASE/notes -H "$AN" -H "$J" -d '{"title":"Học SQL","tags":["db"]}'
run -X POST $BASE/notes -H "$AN" -H "$J" -d '{"title":"Học Docker"}'
run -X POST $BASE/notes -H "$AN" -H "$J" -d '{"title":"Ôn Express","tags":["jwt"]}'

echo; echo "===== 2. Xem chi tiết (200) ====="
run $BASE/notes/$ID -H "$AN"

echo; echo "===== 3. Sửa một phần (200) ====="
run -X PATCH $BASE/notes/$ID -H "$AN" -H "$J" -d '{"content":"Nội dung đã sửa"}'

echo; echo "===== 4. Bỏ ghim / Ghim (200) ====="
run -X DELETE $BASE/notes/$ID/pin -H "$AN"
run -X PUT $BASE/notes/$ID/pin -H "$AN"

echo; echo "===== 5. Danh sách: lọc / tìm / sắp xếp ====="
run "$BASE/notes?tag=jwt&sort=title" -H "$AN"
run "$BASE/notes?pinned=true" -H "$AN"
run "$BASE/notes?q=docker" -H "$AN"

echo; echo "===== 6. Phân trang cursor (limit=2, sort=title) ====="
P1=$(curl -s "$BASE/notes?sort=title&limit=2" -H "$AN")
CUR=$(echo "$P1" | sed -E 's/.*"nextCursor":"([^"]+)".*/\1/')
run "$BASE/notes?sort=title&limit=2" -H "$AN"
run "$BASE/notes?sort=title&limit=2&cursor=$CUR" -H "$AN"

echo; echo "===== 7. Các trường hợp lỗi ====="
run -X POST $BASE/notes -H "$AN" -H "$J" -d '{"title":"","tags":["a","b","c","d","e","f"],"content":123}'
run -X POST $BASE/notes -H "$AN" -H "$J" -d '{"title":"Hack","userId":2,"id":"x"}'
run $BASE/notes/$ID -H "$BINH"
run "$BASE/notes?sort=password" -H "$AN"
run "$BASE/notes?limit=999" -H "$AN"
run $BASE/notes

echo; echo "===== 8. Xóa (204) ====="
run -X DELETE $BASE/notes/$ID -H "$AN"
