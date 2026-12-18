const { Pool } = require("pg");

const createPool = (url = process.env.DATABASE_URL) => new Pool({ connectionString: url });

module.exports = { createPool };
