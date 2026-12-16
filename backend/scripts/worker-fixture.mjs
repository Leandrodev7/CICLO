import { argon2id } from "@noble/hashes/argon2.js";

function base64(bytes) {
  let texto = "";
  for (const byte of bytes) texto += String.fromCharCode(byte);
  return btoa(texto).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

const salt = crypto.getRandomValues(new Uint8Array(16));
const hash = argon2id(
  new TextEncoder().encode("SenhaTeste!123"),
  salt,
  { t: 2, m: 19456, p: 1, dkLen: 32 }
);
console.log(`$argon2id$v=19$m=19456,t=2,p=1$${base64(salt)}$${base64(hash)}`);
