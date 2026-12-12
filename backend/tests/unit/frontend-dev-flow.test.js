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

test("fluxos locais orientam sem expor token no navegador", () => {
  const app = ler("frontend/assets/js/app.js");
  const redefinir = ler("frontend/assets/js/redefinir-senha.js");

  assert.match(app, /emails\.jsonl/);
  assert.match(app, /reenviar-verificacao/);
  assert.doesNotMatch(app, /searchParams\.get\("token"\)/);
  assert.doesNotMatch(app, /Confirmar e-mail \(simulado\)/);

  assert.match(redefinir, /emails\.jsonl/);
  assert.doesNotMatch(redefinir, /searchParams\.get\("token"\)/);
  assert.doesNotMatch(redefinir, /Abrir link de redefinição \(simulado\)/);
});
