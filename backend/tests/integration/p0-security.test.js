import test, { after, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { iniciarServidor } from "../helpers/app.js";
import { criarHttp } from "../helpers/http.js";
import { limparBanco, consultar, contar } from "../helpers/db.js";
import {
  criarClienteDireto,
  criarPlanoDireto,
  pagamentoDoToken,
  tokenDoCheckout,
} from "../helpers/fixtures.js";
import { loginCliente } from "../helpers/sessao.js";
import { enviarWebhook, eventoAssinado } from "../helpers/webhook.js";
import { processarEventos } from "../../src/modules/webhooks/service.js";
import { LIMITES_ROTAS } from "../../src/shared/ratelimit.js";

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

async function criarContrato({ email = "p0@ciclo.local", preco = 4900 } = {}) {
  const plano = await criarPlanoDireto({ precoCentavos: preco });
  const cliente = await criarClienteDireto({ email });
  await loginCliente(http, cliente);

  const resposta = await http.post("/api/assinaturas", { plano_id: plano.id });
  assert.equal(resposta.status, 201);

  const token = tokenDoCheckout(resposta.corpo.checkout?.url);
  assert.ok(token);

  const pagamento = await pagamentoDoToken(token);
  assert.ok(pagamento);
  return { cliente, plano, contrato: resposta.corpo, pagamento, token };
}

function totalEventosDoPagamento(idExterno) {
  return consultar(
    `SELECT count(*)::int AS total FROM eventos_provedor
      WHERE payload->>'external_id' = $1`,
    [idExterno]
  ).then(({ rows }) => rows[0].total);
}

async function exigirLimite(requisicao, limite) {
  assert.ok(limite >= 1);
  let viu429 = false;
  let primeira = null;
  for (let i = 0; i < limite; i += 1) {
    const resposta = await requisicao(i);
    if (i === 0) primeira = resposta.status;
    if (resposta.status === 429) {
      viu429 = true;
      break;
    }
  }
  assert.notEqual(primeira, 429, "a primeira requisicao nao pode ser bloqueada");
  assert.equal(viu429, true, `esperava 429 em ate ${limite} requisicoes`);
}

test("token expirado e rejeitado e nao altera o pagamento", async () => {
  const { pagamento, token } = await criarContrato();

  await consultar(
    "UPDATE pagamentos SET token_checkout_expira_em = now() - interval '1 minute' WHERE id = $1",
    [pagamento.id]
  );

  const resumo = await http.get(`/api/checkout/${token}`);
  assert.equal(resumo.status, 404);

  const simulacao = await http.post(`/api/checkout/${token}/simular`, {
    resultado: "aprovado",
  });
  assert.equal(simulacao.status, 404);

  const estado = await consultar(
    "SELECT situacao, token_checkout_usado_em FROM pagamentos WHERE id = $1",
    [pagamento.id]
  );
  assert.equal(estado.rows[0].situacao, "pending");
  assert.equal(estado.rows[0].token_checkout_usado_em, null);
  assert.equal(await totalEventosDoPagamento(pagamento.id_externo), 0);
});

test("token de checkout e de uso unico apos a simulacao", async () => {
  const { pagamento, token } = await criarContrato();

  const primeira = await http.post(`/api/checkout/${token}/simular`, {
    resultado: "aprovado",
  });
  assert.equal(primeira.status, 202);
  await processarEventos({ limite: 10 });

  const segunda = await http.post(`/api/checkout/${token}/simular`, {
    resultado: "aprovado",
  });
  assert.equal(segunda.status, 404);

  const resumo = await http.get(`/api/checkout/${token}`);
  assert.equal(resumo.status, 200);
  assert.equal(resumo.corpo.token_usado, true);
  assert.equal(resumo.corpo.pagamento.situacao, "confirmed");

  assert.equal(await totalEventosDoPagamento(pagamento.id_externo), 1);
});

test("duas requisicoes simultaneas nao consomem o mesmo token", async () => {
  const { pagamento, token } = await criarContrato();

  const [a, b] = await Promise.all([
    http.post(`/api/checkout/${token}/simular`, { resultado: "aprovado" }),
    http.post(`/api/checkout/${token}/simular`, { resultado: "aprovado" }),
  ]);

  assert.deepEqual([a.status, b.status].sort(), [202, 404]);
  assert.equal(await totalEventosDoPagamento(pagamento.id_externo), 1);

  const usados = await consultar(
    "SELECT token_checkout_usado_em FROM pagamentos WHERE id = $1",
    [pagamento.id]
  );
  assert.ok(usados.rows[0].token_checkout_usado_em);
});

test("estorno por token consumido e rejeitado", async () => {
  const { contrato, pagamento, token } = await criarContrato();

  await http.post(`/api/checkout/${token}/simular`, { resultado: "aprovado" });
  await processarEventos({ limite: 10 });

  const estorno = await http.post(`/api/checkout/${token}/simular`, {
    resultado: "estornado",
  });
  assert.equal(estorno.status, 404);
  await processarEventos({ limite: 10 });

  const estado = await consultar("SELECT situacao FROM pagamentos WHERE id = $1", [
    pagamento.id,
  ]);
  assert.equal(estado.rows[0].situacao, "confirmed");

  const assinatura = await consultar("SELECT situacao FROM assinaturas WHERE id = $1", [
    contrato.assinatura.id,
  ]);
  assert.equal(assinatura.rows[0].situacao, "active");
});

test("webhook legitimo continua funcionando", async () => {
  const { pagamento } = await criarContrato();
  const evento = eventoAssinado({
    tipo: "payment.confirmed",
    idExterno: pagamento.id_externo,
  });

  const resposta = await enviarWebhook(http, evento);
  assert.equal(resposta.status, 200);

  await processarEventos({ limite: 10 });

  const estado = await consultar("SELECT situacao FROM pagamentos WHERE id = $1", [
    pagamento.id,
  ]);
  assert.equal(estado.rows[0].situacao, "confirmed");
});

test("rate limit: cadastro", async () => {
  await exigirLimite(
    (i) =>
      http.post("/api/auth/registrar", {
        email: `cadastro-rl-${i}@ciclo.local`,
        senha: "SenhaForte123!",
        nome_completo: "Cadastro Rate Limit",
      }),
    LIMITES_ROTAS.cadastro.limite
  );
});

test("rate limit: login", async () => {
  await exigirLimite(
    (i) =>
      http.post("/api/auth/login", {
        email: `login-rl-${i}@ciclo.local`,
        senha: "SenhaErrada123!",
      }),
    LIMITES_ROTAS.login.limite
  );
});

test("rate limit: recuperacao de senha", async () => {
  await exigirLimite(
    (i) =>
      http.post("/api/auth/senha/solicitar", {
        email: `senha-rl-${i}@ciclo.local`,
      }),
    LIMITES_ROTAS.senha.limite
  );
});

test("rate limit: verificacao de e-mail", async () => {
  await exigirLimite(
    () => http.post("/api/auth/email/verificar", { token: "x".repeat(20) }),
    LIMITES_ROTAS.verificacaoEmail.limite
  );
});

test("rate limit: checkout", async () => {
  await exigirLimite(
    () => http.get(`/api/checkout/${"a".repeat(24)}`),
    LIMITES_ROTAS.checkout.limite
  );
});

test("rate limit: webhooks", async () => {
  const evento = eventoAssinado({
    tipo: "payment.confirmed",
    idExterno: "sim_rate_limit",
  });

  await exigirLimite(
    () =>
      http.post("/api/webhooks/simulator", evento.corpo, {
        cabecalhos: {
          "content-type": "application/json",
          "x-ciclo-signature": "0".repeat(64),
        },
      }),
    LIMITES_ROTAS.webhooks.limite
  );
});
