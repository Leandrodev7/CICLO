import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const raiz = path.resolve(import.meta.dirname, "..", "..", "..");

function ler(relativo) {
  return fs.readFileSync(path.join(raiz, relativo), "utf8");
}

test("frontend nao chama endpoint de outbox removido", () => {
  const arquivos = [
    "frontend/assets/js/app.js",
    "frontend/assets/js/redefinir-senha.js",
    "frontend/assets/js/api.js",
    "frontend/verificar-email.html",
    "frontend/redefinir-senha.html",
    "frontend/app.html",
  ];

  for (const arquivo of arquivos) {
    const conteudo = ler(arquivo);
    assert.equal(conteudo.includes("/api/auth/dev/outbox"), false, `${arquivo} ainda referencia /dev/outbox`);
  }
});

test("fluxos publicos orientam sem expor token nem simular envio", () => {
  const app = ler("frontend/assets/js/app.js");
  const redefinir = ler("frontend/assets/js/redefinir-senha.js");

  assert.doesNotMatch(app, /emails\.jsonl/);
  assert.doesNotMatch(app, /reenviar-verificacao/);
  assert.match(app, /não envia e-mails automaticamente/);
  assert.doesNotMatch(app, /searchParams\.get\("token"\)/);
  assert.doesNotMatch(app, /Confirmar e-mail \(simulado\)/);

  assert.doesNotMatch(redefinir, /emails\.jsonl/);
  assert.match(redefinir, /envio real de e-mail não está disponível/);
  assert.match(redefinir, /token\.length >= 20/);
  assert.match(redefinir, /bloco-sem-token/);
  assert.match(ler("frontend/redefinir-senha.html"), /id="bloco-sem-token"/);
  assert.doesNotMatch(redefinir, /searchParams\.get\("token"\)/);
  assert.doesNotMatch(redefinir, /Abrir link de redefinição \(simulado\)/);
});
