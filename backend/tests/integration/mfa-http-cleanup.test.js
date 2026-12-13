import test, { after, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { iniciarServidor } from "../helpers/app.js";
import { criarHttp } from "../helpers/http.js";
import { limparBanco, consultar } from "../helpers/db.js";
import { criarAdminDireto } from "../helpers/fixtures.js";
import { totp } from "../../src/shared/security.js";

let servidor;
let http;

before(async () => {
  servidor = await iniciarServidor();
  http = criarHttp(servidor.base);
});

beforeEach(async () => {
  await limparBanco();
  http.limparSessao();
});

after(async () => {
  await servidor.fechar();
});

test("sucesso no MFA limpa contador do usuario e preserva historico de falhas do IP", async () => {
  const admin = await criarAdminDireto({ email: "limpeza@ciclo.local" });
  const login = await http.post("/api/auth/login", { email: admin.email, senha: admin.senha });
  assert.equal(login.status, 200);

  for (let i = 0; i < 2; i += 1) {
    const falha = await http.post("/api/auth/mfa", { codigo: "000000" });
    assert.equal(falha.status, 403);
  }

  const ok = await http.post("/api/auth/mfa", { codigo: totp(admin.segredo) });
  assert.equal(ok.status, 200);

  // A tabela tambem guarda os contadores genericos de rota (chave "rota:*").
  // Este teste verifica apenas os contadores de MFA.
  const limites = await consultar(
    "SELECT chave, contador FROM limites_tentativas WHERE chave LIKE 'mfa:%' ORDER BY chave"
  );
  assert.equal(limites.rows.length, 1);
  assert.match(limites.rows[0].chave, /^mfa:ip:/);
  assert.equal(limites.rows[0].contador, 2);
});
