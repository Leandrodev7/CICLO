import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import argon2 from "argon2";

const OPCOES_ARGON = Object.freeze({
  type: argon2.argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
});

export async function hashSenha(senha) {
  return argon2.hash(senha, OPCOES_ARGON);
}

export async function verificarSenha(hash, senha) {
  try {
    return await argon2.verify(hash, senha);
  } catch {
    return false;
  }
}

export function gerarToken(bytes = 32) {
  return randomBytes(bytes).toString("base64url");
}

export function sha256(valor) {
  return createHash("sha256").update(valor).digest("hex");
}

export function hmacSha256(segredo, valor) {
  return createHmac("sha256", segredo).update(valor).digest("hex");
}

export function compararSeguro(a, b) {
  const bufferA = Buffer.from(String(a));
  const bufferB = Buffer.from(String(b));
  if (bufferA.length !== bufferB.length) return false;
  return timingSafeEqual(bufferA, bufferB);
}

const ALFABETO_BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Decodificar(entrada) {
  const limpo = String(entrada).toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = 0;
  let valor = 0;
  const saida = [];
  for (const caractere of limpo) {
    const indice = ALFABETO_BASE32.indexOf(caractere);
    if (indice === -1) continue;
    valor = (valor << 5) | indice;
    bits += 5;
    if (bits >= 8) {
      saida.push((valor >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(saida);
}

export function gerarSegredoTotp() {
  return randomBytes(20).toString("hex").toUpperCase().slice(0, 32)
    .replace(/./g, (c) => ALFABETO_BASE32[parseInt(c, 16) % 32]);
}

export function totp(segredoBase32, passo = Math.floor(Date.now() / 30000)) {
  const chave = base32Decodificar(segredoBase32);
  const contador = Buffer.alloc(8);
  contador.writeBigUInt64BE(BigInt(passo));
  const digest = createHmac("sha1", chave).update(contador).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const codigo =
    (digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
  return String(codigo).padStart(6, "0");
}

export function verificarTotp(segredoBase32, codigo, janela = 1) {
  const limpo = String(codigo ?? "").replace(/\s/g, "");
  if (!/^\d{6}$/.test(limpo)) return null;
  const atual = Math.floor(Date.now() / 30000);
  for (let deslocamento = -janela; deslocamento <= janela; deslocamento += 1) {
    const passo = atual + deslocamento;
    if (totp(segredoBase32, passo) === limpo) return passo;
  }
  return null;
}

export function urlOtpauth(segredo, emailConta) {
  const rotulo = encodeURIComponent(`CICLO:${emailConta}`);
  return (
    `otpauth://totp/${rotulo}?secret=${segredo}` +
    "&issuer=CICLO&algorithm=SHA1&digits=6&period=30"
  );
}
