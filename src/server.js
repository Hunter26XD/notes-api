const { createApp } = require("./app");
const { createPool } = require("./db");
const { migrate, ensureDatabase } = require("./migrate");

const PORT = process.env.PORT || 3000;

(async () => {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("Thiếu biến môi trường DATABASE_URL");
  await ensureDatabase(url);
  const pool = createPool(url);
  await migrate(pool);
  createApp({ pool }).listen(PORT, () => console.log(`Notes API chạy tại http://localhost:${PORT}`));
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
