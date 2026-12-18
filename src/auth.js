const crypto = require("crypto");
const jwt = require("jsonwebtoken");

const hashPassword = (password) => {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64);
  return `${salt.toString("hex")}:${hash.toString("hex")}`;
};

const verifyPassword = (password, stored) => {
  const [saltHex, hashHex] = stored.split(":");
  const expected = Buffer.from(hashHex, "hex");
  const actual = crypto.scryptSync(password, Buffer.from(saltHex, "hex"), expected.length);
  return crypto.timingSafeEqual(actual, expected);
};

const signToken = (userId, secret) => jwt.sign({ sub: userId }, secret, { expiresIn: "1h" });
const verifyToken = (token, secret) => jwt.verify(token, secret);

module.exports = { hashPassword, verifyPassword, signToken, verifyToken };
