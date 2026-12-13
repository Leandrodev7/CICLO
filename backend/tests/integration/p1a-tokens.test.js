import test, { after, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { iniciarServidor } from "../helpers/app.js";
import { criarHttp } from "../helpers/http.js";
import { limparBanco, consultar } from "../helpers/db.js";
import {
  criarClienteDireto,
  inserirToken,
  SENHA_PADRAO,
} from "../helpers/fixtures.js";
import { comTransacao } from "../../src/shared/db.js";
import { hashSenha, sha256 } from "../../src/shared/security.js";
import {
  redefinirSenhaNaTransacao,
  verificarEmailNaTransacao,
} from "../../src/modules/authentication/service.js";

let servidor;
let http;

before(async () => {
  servidor = await iniciarServidor();
  http = criarHttp(servidor.base);
});

beforeEach(async () => {
  await limparBanco();
  http.limparSessao();
  delete process.env.CICLO_TESTE_FALHA_EMAIL;
});

after(async () => {
  delete process.env.CICLO_TESTE_FALHA_EMAIL;
  await servidor.fechar();
});

async function tokenNoBanco(token) {
  const { rows } = await consultar(
    "SELECT id, usuario_id, finalidade, usado_em, expira_em FROM tokens_autenticacao WHERE token_hash = $1",
    [sha256(token)]
  );
  return rows[0] ?? null;
}

async function contarTokens({ usuarioId, finalidade, usados }) {
  const filtroUsado = usados === true ? "AND usado_em IS NOT NULL" : usados === false ? "AND usado_em IS NULL" : "";
  const { rows } = await consultar(
    `SELECT count(*)::int AS total FROM tokens_autenticacao
      WHERE usuario_id = $1 AND finalidade = $2 ${filtroUsado}`,
    [usuarioId, finalidade]
  );
  return rows[0].total;
}

test("token e armazenado apenas como hash", async () => {
  const cliente = await criarClienteDireto({ email: "hash@ciclo.local" });
  const token = "token-armazenado-como-hash-123456";
  await inserirToken(cliente.usuarioId, "redefinir_senha", token);

  const { rows } = await consultar(
    "SELECT token_hash FROM tokens_autenticacao WHERE usuario_id = $1",
    [cliente.usuarioId]
  );
  assert.equal(rows[0].token_hash, sha256(token));
  assert.notEqual(rows[0].token_hash, token);
});

test("token de redefinicao expirado e recusado sem alterar a senha", async () => {
  const cliente = await criarClienteDireto({ email: "expirado@ciclo.local" });
  const token = "token-redefinicao-expirado-1234567";
  await inserirToken(cliente.usuarioId, "redefinir_senha", token, -1);

  const resposta = await http.post("/api/auth/senha/redefinir", {
    token,
    senha: "NovaSenhaForte456!",
  });
  assert.equal(resposta.status, 422);

  const login = await http.post("/api/auth/login", {
    email: cliente.email,
    senha: SENHA_PADRAO,
  });
  assert.equal(login.status, 200);

  const registro = await tokenNoBanco(token);
  assert.equal(registro.usado_em, null);
});

test("token de redefinicao e consumido uma unica vez", async () => {
  const cliente = await criarClienteDireto({ email: "unico@ciclo.local" });
  const token = "token-redefinicao-uso-unico-123456";
  await inserirToken(cliente.usuarioId, "redefinir_senha", token);

  const primeira = await http.post("/api/auth/senha/redefinir", {
    token,
    senha: "NovaSenhaForte456!",
  });
  assert.equal(primeira.status, 200);

  const segunda = await http.post("/api/auth/senha/redefinir", {
    token,
    senha: "OutraSenhaForte789!",
  });
  assert.equal(segunda.status, 422);

  http.limparSessao();
  const nova = await http.post("/api/auth/login", {
    email: cliente.email,
    senha: "NovaSenhaForte456!",
  });
  assert.equal(nova.status, 200);

  http.limparSessao();
  const descartada = await http.post("/api/auth/login", {
    email: cliente.email,
    senha: "OutraSenhaForte789!",
  });
  assert.equal(descartada.status, 403);
});

test("duas redefinicoes simultaneas consomem o token apenas uma vez", async () => {
  const cliente = await criarClienteDireto({ email: "corrida-reset@ciclo.local" });
  const token = "token-redefinicao-concorrente-123456";
  await inserirToken(cliente.usuarioId, "redefinir_senha", token);

  const senhas = ["SenhaCorridaA12345!", "SenhaCorridaB12345!"];
  const respostas = await Promise.all(
    senhas.map((senha) =>
      http.post("/api/auth/senha/redefinir", { token, senha })
    )
  );

  const status = respostas.map((r) => r.status).sort((a, b) => a - b);
  assert.deepEqual(status, [200, 422]);

  const vencedora = senhas[respostas.findIndex((r) => r.status === 200)];
  const excluida = senhas[respostas.findIndex((r) => r.status === 422)];

  http.limparSessao();
  const loginVencedora = await http.post("/api/auth/login", {
    email: cliente.email,
    senha: vencedora,
  });
  assert.equal(loginVencedora.status, 200);

  http.limparSessao();
  const loginExcluida = await http.post("/api/auth/login", {
    email: cliente.email,
    senha: excluida,
  });
  assert.equal(loginExcluida.status, 403);

  const registro = await tokenNoBanco(token);
  assert.ok(registro.usado_em);
});

test("nova solicitacao de senha invalida o token anterior", async () => {
  const cliente = await criarClienteDireto({ email: "invalidar-reset@ciclo.local" });
  const tokenAntigo = "token-redefinicao-antigo-123456789";
  await inserirToken(cliente.usuarioId, "redefinir_senha", tokenAntigo);

  const solicitacao = await http.post("/api/auth/senha/solicitar", {
    email: cliente.email,
  });
  assert.equal(solicitacao.status, 202);

  const antigo = await tokenNoBanco(tokenAntigo);
  assert.ok(antigo.usado_em);

  assert.equal(
    await contarTokens({ usuarioId: cliente.usuarioId, finalidade: "redefinir_senha", usados: false }),
    1
  );

  // O novo token e guardado apenas como hash e tem expiracao futura.
  const { rows: novos } = await consultar(
    `SELECT token_hash, expira_em FROM tokens_autenticacao
      WHERE usuario_id = $1 AND finalidade = 'redefinir_senha' AND usado_em IS NULL`,
    [cliente.usuarioId]
  );
  assert.match(novos[0].token_hash, /^[a-f0-9]{64}$/);
  assert.ok(new Date(novos[0].expira_em).getTime() > Date.now());

  const reutilizar = await http.post("/api/auth/senha/redefinir", {
    token: tokenAntigo,
    senha: "NovaSenhaForte456!",
  });
  assert.equal(reutilizar.status, 422);
});

test("token de verificacao expirado e recusado", async () => {
  const cliente = await criarClienteDireto({
    email: "verificar-expirado@ciclo.local",
    verificado: false,
  });
  const token = "token-verificacao-expirado-1234567";
  await inserirToken(cliente.usuarioId, "verificar_email", token, -1);

  const resposta = await http.post("/api/auth/email/verificar", { token });
  assert.equal(resposta.status, 422);

  const { rows } = await consultar(
    "SELECT email_verificado_em FROM usuarios WHERE id = $1",
    [cliente.usuarioId]
  );
  assert.equal(rows[0].email_verificado_em, null);
});

test("duas verificacoes simultaneas consomem o token apenas uma vez", async () => {
  const cliente = await criarClienteDireto({
    email: "corrida-verificar@ciclo.local",
    verificado: false,
  });
  const token = "token-verificacao-concorrente-123456";
  await inserirToken(cliente.usuarioId, "verificar_email", token);

  const [a, b] = await Promise.all([
    http.post("/api/auth/email/verificar", { token }),
    http.post("/api/auth/email/verificar", { token }),
  ]);

  assert.deepEqual([a.status, b.status].sort((x, y) => x - y), [200, 422]);

  const { rows } = await consultar(
    "SELECT email_verificado_em FROM usuarios WHERE id = $1",
    [cliente.usuarioId]
  );
  assert.ok(rows[0].email_verificado_em);

  const registro = await tokenNoBanco(token);
  assert.ok(registro.usado_em);
});

test("reenvio de verificacao invalida o token anterior", async () => {
  const cliente = await criarClienteDireto({
    email: "invalidar-verificar@ciclo.local",
    verificado: false,
  });
  const tokenAntigo = "token-verificacao-antigo-123456789";
  await inserirToken(cliente.usuarioId, "verificar_email", tokenAntigo);

  const reenvio = await http.post("/api/auth/dev/reenviar-verificacao", {
    email: cliente.email,
  });
  assert.equal(reenvio.status, 202);

  const antigo = await tokenNoBanco(tokenAntigo);
  assert.ok(antigo.usado_em);
  assert.equal(
    await contarTokens({ usuarioId: cliente.usuarioId, finalidade: "verificar_email", usados: false }),
    1
  );

  const reutilizar = await http.post("/api/auth/email/verificar", { token: tokenAntigo });
  assert.equal(reutilizar.status, 422);
});

test("reenvio de verificacao nao revela existencia de conta", async () => {
  const cliente = await criarClienteDireto({
    email: "existe-reenvio@ciclo.local",
    verificado: false,
  });

  const existente = await http.post("/api/auth/dev/reenviar-verificacao", {
    email: cliente.email,
  });
  const inexistente = await http.post("/api/auth/dev/reenviar-verificacao", {
    email: "nao-existe-reenvio@ciclo.local",
  });

  assert.equal(existente.status, 202);
  assert.equal(inexistente.status, 202);
  assert.deepEqual(existente.corpo, inexistente.corpo);
});

test("falha de envio no cadastro nao deixa token valido", async () => {
  process.env.CICLO_TESTE_FALHA_EMAIL = "1";

  const resposta = await http.post("/api/auth/registrar", {
    email: "falha-cadastro@ciclo.local",
    senha: SENHA_PADRAO,
    nome_completo: "Falha Cadastro",
  });
  assert.equal(resposta.status, 503);
  assert.equal(resposta.corpo.erro.codigo, "email_indisponivel");
  assert.doesNotMatch(JSON.stringify(resposta.corpo), /token=/i);

  const { rows } = await consultar(
    "SELECT id FROM usuarios WHERE lower(email) = 'falha-cadastro@ciclo.local'"
  );
  assert.equal(rows.length, 1);
  assert.equal(
    await contarTokens({ usuarioId: rows[0].id, finalidade: "verificar_email", usados: false }),
    0
  );
});

test("falha de envio na solicitacao de senha mantem resposta generica e invalida token", async () => {
  const cliente = await criarClienteDireto({ email: "falha-reset@ciclo.local" });
  process.env.CICLO_TESTE_FALHA_EMAIL = "1";

  const existente = await http.post("/api/auth/senha/solicitar", {
    email: cliente.email,
  });
  const inexistente = await http.post("/api/auth/senha/solicitar", {
    email: "nao-existe-falha@ciclo.local",
  });

  assert.equal(existente.status, 202);
  assert.equal(inexistente.status, 202);
  assert.deepEqual(existente.corpo, inexistente.corpo);
  assert.equal(
    await contarTokens({ usuarioId: cliente.usuarioId, finalidade: "redefinir_senha", usados: false }),
    0
  );
});

test("falha de envio no reenvio de verificacao invalida o token novo", async () => {
  const cliente = await criarClienteDireto({
    email: "falha-reenvio@ciclo.local",
    verificado: false,
  });
  process.env.CICLO_TESTE_FALHA_EMAIL = "1";

  const resposta = await http.post("/api/auth/dev/reenviar-verificacao", {
    email: cliente.email,
  });
  assert.equal(resposta.status, 202);
  assert.equal(
    await contarTokens({ usuarioId: cliente.usuarioId, finalidade: "verificar_email", usados: false }),
    0
  );
});

test("rollback transacional nao consome o token nem altera a senha", async () => {
  const cliente = await criarClienteDireto({ email: "rollback-reset@ciclo.local" });
  const token = "token-redefinicao-rollback-1234567";
  await inserirToken(cliente.usuarioId, "redefinir_senha", token);

  const senhaHash = await hashSenha("SenhaIntermediaria123!");
  await assert.rejects(
    comTransacao(async (client) => {
      await redefinirSenhaNaTransacao(client, {
        token,
        senhaHash,
        contexto: { ip: null },
      });
      throw new Error("falha simulada apos consumo");
    }),
    /falha simulada apos consumo/
  );

  const registro = await tokenNoBanco(token);
  assert.equal(registro.usado_em, null);

  const loginAntigo = await http.post("/api/auth/login", {
    email: cliente.email,
    senha: SENHA_PADRAO,
  });
  assert.equal(loginAntigo.status, 200);

  const reutilizado = await http.post("/api/auth/senha/redefinir", {
    token,
    senha: "NovaSenhaForte456!",
  });
  assert.equal(reutilizado.status, 200);
});

test("rollback transacional nao marca o e-mail como verificado", async () => {
  const cliente = await criarClienteDireto({
    email: "rollback-verificar@ciclo.local",
    verificado: false,
  });
  const token = "token-verificacao-rollback-1234567";
  await inserirToken(cliente.usuarioId, "verificar_email", token);

  await assert.rejects(
    comTransacao(async (client) => {
      await verificarEmailNaTransacao(client, { token, contexto: { ip: null } });
      throw new Error("falha simulada na verificacao");
    }),
    /falha simulada na verificacao/
  );

  const { rows } = await consultar(
    "SELECT email_verificado_em FROM usuarios WHERE id = $1",
    [cliente.usuarioId]
  );
  assert.equal(rows[0].email_verificado_em, null);

  const registro = await tokenNoBanco(token);
  assert.equal(registro.usado_em, null);

  const reutilizado = await http.post("/api/auth/email/verificar", { token });
  assert.equal(reutilizado.status, 200);
});

test("fluxos normais de verificacao e redefinicao continuam funcionando", async () => {
  const cliente = await criarClienteDireto({
    email: "normal@ciclo.local",
    verificado: false,
  });

  const tokenVerificacao = "token-verificacao-normal-1234567";
  await inserirToken(cliente.usuarioId, "verificar_email", tokenVerificacao);
  const verificacao = await http.post("/api/auth/email/verificar", {
    token: tokenVerificacao,
  });
  assert.equal(verificacao.status, 200);

  const tokenRedefinicao = "token-redefinicao-normal-1234567";
  await inserirToken(cliente.usuarioId, "redefinir_senha", tokenRedefinicao);
  const redefinicao = await http.post("/api/auth/senha/redefinir", {
    token: tokenRedefinicao,
    senha: "NovaSenhaForte456!",
  });
  assert.equal(redefinicao.status, 200);

  http.limparSessao();
  const login = await http.post("/api/auth/login", {
    email: cliente.email,
    senha: "NovaSenhaForte456!",
  });
  assert.equal(login.status, 200);
});
