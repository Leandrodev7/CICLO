import test, { after, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { iniciarServidor } from "../helpers/app.js";
import { criarHttp } from "../helpers/http.js";
import { limparBanco, consultar } from "../helpers/db.js";
import { criarAdminDireto } from "../helpers/fixtures.js";
import { totp } from "../../src/shared/security.js";
import { comTransacao } from "../../src/shared/db.js";
import { concluirMfaNaTransacao } from "../../src/modules/authentication/service.js";
import { chavesMfa } from "../../src/shared/mfa-limit.js";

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

async function loginPendente(admin) {
  const login = await http.post("/api/auth/login", {
    email: admin.email,
    senha: admin.senha,
  });
  assert.equal(login.status, 200);
  assert.equal(login.corpo.mfa_requerido, true);
  return login;
}

test("MFA retorna 429 com Retry-After na 6a tentativa e bloqueia antes do TOTP", async () => {
  const admin = await criarAdminDireto({ email: "mfa429@ciclo.local" });
  await loginPendente(admin);

  for (let i = 0; i < 5; i += 1) {
    const resposta = await http.post("/api/auth/mfa", { codigo: "000000" });
    assert.equal(resposta.status, 403);
    assert.equal(resposta.corpo.erro.codigo, "proibido");
  }

  const codigoCorreto = totp(admin.segredo);
  const bloqueada = await http.post("/api/auth/mfa", { codigo: codigoCorreto });
  assert.equal(bloqueada.status, 429);
  assert.equal(bloqueada.corpo.erro.codigo, "mfa_bloqueado");
  const retryAfter = Number(bloqueada.headers.get("retry-after"));
  assert.ok(Number.isFinite(retryAfter) && retryAfter > 0);
  assert.ok(retryAfter <= 15 * 60);

  const sessao = await consultar(
    "SELECT mfa_verificado, mfa_ultimo_passo FROM sessoes s JOIN usuarios u ON u.id = s.usuario_id WHERE u.email = $1",
    [admin.email]
  );
  assert.equal(sessao.rows[0].mfa_verificado, false);
  assert.equal(sessao.rows[0].mfa_ultimo_passo, null);
});

test("sessao invalida retorna 403 sessao_invalida e nao consome tentativa", async () => {
  const admin = await criarAdminDireto({ email: "sessaoinvalida@ciclo.local" });
  await loginPendente(admin);

  // Invalida a sessao atual no banco (simula revogacao/expiracao) sem tocar limites.
  await consultar("UPDATE sessoes SET revogada_em = now() WHERE usuario_id = $1", [admin.usuarioId]);

  const resposta = await http.post("/api/auth/mfa", { codigo: totp(admin.segredo) });
  assert.equal(resposta.status, 403);
  assert.equal(resposta.corpo.erro.codigo, "sessao_invalida");

  // Ignora os contadores genericos de rota ("rota:*"), que sao independentes
  // das tentativas de MFA.
  const limites = await consultar(
    "SELECT count(*)::int AS total FROM limites_tentativas WHERE chave LIKE 'mfa:%'"
  );
  assert.equal(limites.rows[0].total, 0);
});

test("codigo incorreto e reutilizado retornam a mesma resposta externa", async () => {
  const admin = await criarAdminDireto({ email: "indistinto@ciclo.local" });
  await loginPendente(admin);

  const codigo = totp(admin.segredo);
  const ok = await http.post("/api/auth/mfa", { codigo });
  assert.equal(ok.status, 200);

  // Nova sessao pendente para testar reuso.
  http.limparSessao();
  await loginPendente(admin);
  const reuso = await http.post("/api/auth/mfa", { codigo });
  const errado = await http.post("/api/auth/mfa", { codigo: "000000" });

  assert.equal(reuso.status, 403);
  assert.equal(errado.status, 403);
  assert.equal(reuso.corpo.erro.codigo, "proibido");
  assert.deepEqual(reuso.corpo, errado.corpo);
});

test("duas requisicoes simultaneas com o mesmo codigo concluem apenas uma vez", async () => {
  const admin = await criarAdminDireto({ email: "corrida@ciclo.local" });
  await loginPendente(admin);

  const codigo = totp(admin.segredo);
  const [a, b] = await Promise.all([
    http.post("/api/auth/mfa", { codigo }),
    http.post("/api/auth/mfa", { codigo }),
  ]);

  const status = [a.status, b.status].sort((x, y) => x - y);
  assert.deepEqual(status, [200, 403]);
  const falha = a.status === 403 ? a : b;
  assert.equal(falha.corpo.erro.codigo, "proibido");

  const estado = await consultar(
    "SELECT mfa_verificado FROM sessoes WHERE usuario_id = $1 ORDER BY criada_em DESC LIMIT 1",
    [admin.usuarioId]
  );
  assert.equal(estado.rows[0].mfa_verificado, true);
});

test("bloqueio por IP nao consome cota do usuario", async () => {
  const vitima = await criarAdminDireto({ email: "vitima@ciclo.local" });
  // Preenche a cota de IP com outro identificador de usuario.
  const chaveIp = chavesMfa("usuario-qualquer", "127.0.0.1").ip;
  await consultar(
    `INSERT INTO limites_tentativas (chave, contador, janela_inicio, bloqueado_ate)
     VALUES ($1, 21, now(), now() + interval '15 minutes')`,
    [chaveIp]
  );

  await loginPendente(vitima);
  const resposta = await http.post("/api/auth/mfa", { codigo: "000000" });
  assert.equal(resposta.status, 429);
  assert.equal(resposta.corpo.erro.codigo, "mfa_bloqueado");

  const chaveUsuario = chavesMfa(vitima.usuarioId, "127.0.0.1").usuario;
  const contadorUsuario = await consultar(
    "SELECT contador FROM limites_tentativas WHERE chave = $1",
    [chaveUsuario]
  );
  // Se a chave do usuario existe, nao pode ter sido incrementada como tentativa valida.
  assert.equal(contadorUsuario.rows[0]?.contador ?? 0, 0);
});

test("rollback real no PostgreSQL: falha na auditoria de sucesso desfaz passo, sessao e limpeza", async () => {
  const admin = await criarAdminDireto({ email: "rollback@ciclo.local" });
  const login = await http.post("/api/auth/login", {
    email: admin.email,
    senha: admin.senha,
  });
  assert.equal(login.status, 200);
  const sessao = await consultar(
    "SELECT id FROM sessoes WHERE usuario_id = $1 ORDER BY criada_em DESC LIMIT 1",
    [admin.usuarioId]
  );
  const sessaoId = sessao.rows[0].id;

  let erroCapturado;
  try {
    await comTransacao(async (client) => {
      const original = client.query.bind(client);
      client.query = (...args) => {
        const sql = args[0];
        if (typeof sql === "string" && sql.includes("INSERT INTO auditoria")) {
          return Promise.reject(new Error("falha simulada na auditoria"));
        }
        return original(...args);
      };
      try {
        return await concluirMfaNaTransacao(client, {
          usuarioId: admin.usuarioId,
          sessaoId,
          codigo: totp(admin.segredo),
          ip: "203.0.113.77",
        });
      } finally {
        client.query = original;
      }
    });
    assert.fail("esperava erro");
  } catch (erro) {
    erroCapturado = erro;
  }
  assert.match(erroCapturado.message, /falha simulada na auditoria/);

  const estado = await consultar(
    `SELECT u.mfa_ultimo_passo, s.mfa_verificado
     FROM usuarios u JOIN sessoes s ON s.usuario_id = u.id
     WHERE u.id = $1 AND s.id = $2`,
    [admin.usuarioId, sessaoId]
  );
  assert.equal(estado.rows[0].mfa_ultimo_passo, null);
  assert.equal(estado.rows[0].mfa_verificado, false);

  const limites = await consultar(
    "SELECT chave, contador FROM limites_tentativas WHERE chave LIKE 'mfa:%' ORDER BY chave"
  );
  assert.deepEqual(limites.rows, []);
});
