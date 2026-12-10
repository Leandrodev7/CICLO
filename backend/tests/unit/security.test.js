import test from "node:test";
import assert from "node:assert/strict";
import {
  base32Decodificar,
  compararSeguro,
  gerarSegredoTotp,
  gerarToken,
  hashSenha,
  hmacSha256,
  sha256,
  totp,
  verificarSenha,
  verificarTotp,
} from "../../src/shared/security.js";

test("Argon2id gera hash diferente do texto e valida a senha", async () => {
  const hash = await hashSenha("SenhaForte123!");
  assert.match(hash, /^\$argon2id\$/);
  assert.notEqual(hash, "SenhaForte123!");
  assert.equal(await verificarSenha(hash, "SenhaForte123!"), true);
  assert.equal(await verificarSenha(hash, "senha-errada"), false);
});

test("hashes Argon2id usam salt aleatorio", async () => {
  const primeiro = await hashSenha("SenhaForte123!");
  const segundo = await hashSenha("SenhaForte123!");
  assert.notEqual(primeiro, segundo);
});

test("verificarSenha devolve false para hash invalido em vez de lancar", async () => {
  assert.equal(await verificarSenha("nao-e-um-hash", "x"), false);
});

test("tokens aleatorios sao imprevisiveis e url-safe", () => {
  const a = gerarToken();
  const b = gerarToken();
  assert.notEqual(a, b);
  assert.match(a, /^[A-Za-z0-9_-]+$/);
  assert.ok(a.length >= 40);
});

test("sha256 e hmac sao deterministicos e distintos", () => {
  assert.equal(sha256("ciclo"), sha256("ciclo"));
  assert.notEqual(sha256("ciclo"), sha256("Ciclo"));
  assert.equal(hmacSha256("segredo", "corpo"), hmacSha256("segredo", "corpo"));
  assert.notEqual(hmacSha256("segredo", "corpo"), hmacSha256("outro", "corpo"));
});

test("compararSeguro compara conteudo e tamanho", () => {
  assert.equal(compararSeguro("abc", "abc"), true);
  assert.equal(compararSeguro("abc", "abd"), false);
  assert.equal(compararSeguro("abc", "abcd"), false);
  assert.equal(compararSeguro("", ""), true);
});

test("base32 decodifica o segredo e gera TOTP de 6 digitos", () => {
  const segredo = "JBSWY3DPEHPK3PXP";
  const bytes = base32Decodificar(segredo);
  assert.ok(bytes.length > 0);
  const codigo = totp(segredo, 1_000);
  assert.match(codigo, /^\d{6}$/);
  // RFC 6238 vetor conhecido com chave "12345678901234567890" em base32.
  const chave = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
  assert.equal(totp(chave, 1), "287082");
});

test("verificarTotp aceita codigo atual e rejeita codigo invalido", () => {
  const segredo = gerarSegredoTotp();
  const atual = totp(segredo);
  assert.notEqual(verificarTotp(segredo, atual), null);
  assert.equal(verificarTotp(segredo, "000000"), null);
  assert.equal(verificarTotp(segredo, "12345"), null);
  assert.equal(verificarTotp(segredo, "abcdef"), null);
});
