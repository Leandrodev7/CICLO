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
import { processarEventos } from "../../src/modules/webhooks/service.js";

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

async function aprovarCheckout(token) {
  const resposta = await http.post(`/api/checkout/${token}/simular`, {
    resultado: "aprovado",
  });
  assert.equal(resposta.status, 202);
  const resultados = await processarEventos({ limite: 10 });
  assert.ok(resultados.length >= 1);
}

async function clienteComSessao(email = "cliente@ciclo.local", verificado = true) {
  const cliente = await criarClienteDireto({ email, verificado });
  await loginCliente(http, cliente);
  return cliente;
}

test("contratacao exige e-mail verificado e plano ativo", async () => {
  const plano = await criarPlanoDireto();
  await clienteComSessao("nao-verificado@ciclo.local", false);

  const semVerificacao = await http.post("/api/assinaturas", { plano_id: plano.id });
  assert.equal(semVerificacao.status, 409);
  assert.equal(semVerificacao.corpo.erro.codigo, "email_nao_verificado");

  const inativo = await criarPlanoDireto({ nome: "Desligado", ativo: false });
  const outro = await criarClienteDireto({ email: "outro@ciclo.local" });
  http.limparSessao();
  await loginCliente(http, outro);
  const planoInativo = await http.post("/api/assinaturas", { plano_id: inativo.id });
  assert.equal(planoInativo.status, 409);
  assert.equal(planoInativo.corpo.erro.codigo, "plano_inativo");
});

test("contratacao cria assinatura pending_checkout e cobranca propria", async () => {
  const plano = await criarPlanoDireto({ precoCentavos: 9900, periodicidade: "mensal" });
  const cliente = await clienteComSessao("contratar@ciclo.local");

  const resposta = await http.post("/api/assinaturas", { plano_id: plano.id });
  assert.equal(resposta.status, 201);
  assert.equal(resposta.corpo.assinatura.situacao, "pending_checkout");
  assert.equal(resposta.corpo.assinatura.preco_centavos, 9900);
  const token = tokenDoCheckout(resposta.corpo.checkout?.url);
  assert.ok(token);

  const pagamento = await pagamentoDoToken(token);
  assert.ok(pagamento);
  assert.equal(pagamento.situacao, "pending");
  assert.equal(pagamento.valor_centavos, 9900);
  assert.equal(pagamento.assinatura_id, resposta.corpo.assinatura.id);
  assert.equal(pagamento.cliente_id, cliente.clienteId);
});

test("cliente nao pode manter duas assinaturas abertas", async () => {
  const plano = await criarPlanoDireto();
  const cliente = await clienteComSessao("duas@ciclo.local");

  assert.equal((await http.post("/api/assinaturas", { plano_id: plano.id })).status, 201);
  const segunda = await http.post("/api/assinaturas", { plano_id: plano.id });
  assert.equal(segunda.status, 409);

  // Defesa no banco, independente da API.
  await assert.rejects(
    consultar(
      `INSERT INTO assinaturas
         (cliente_id, plano_id, situacao, plano_nome, preco_centavos, periodicidade,
          periodo_inicio, periodo_fim)
       VALUES ($1, $2, 'active', 'Duplicada', 1000, 'mensal', now(), now() + interval '30 days')`,
      [cliente.clienteId, plano.id]
    ),
    (erro) => erro.code === "23505"
  );
});

test("cancelar checkout pendente encerra imediatamente e cancela cobranca", async () => {
  const plano = await criarPlanoDireto();
  await clienteComSessao("cancelar@ciclo.local");
  const contrato = await http.post("/api/assinaturas", {
    plano_id: plano.id,
  });

  const cancelamento = await http.post("/api/assinaturas/atual/cancelar");
  assert.equal(cancelamento.status, 200);
  assert.equal(cancelamento.corpo.assinatura.situacao, "canceled");
  assert.ok(cancelamento.corpo.assinatura.encerrada_em);

  const pagamento = await pagamentoDoToken(
    tokenDoCheckout(contrato.corpo.checkout?.url)
  );
  const { rows } = await consultar("SELECT situacao FROM pagamentos WHERE id = $1", [
    pagamento.id,
  ]);
  assert.equal(rows[0].situacao, "canceled");
});

test("pagamento confirmado ativa assinatura e agenda cancelamento futuro", async () => {
  const plano = await criarPlanoDireto({ precoCentavos: 4900 });
  await clienteComSessao("ativa@ciclo.local");
  const contrato = await http.post("/api/assinaturas", { plano_id: plano.id });

  await aprovarCheckout(tokenDoCheckout(contrato.corpo.checkout?.url));

  const atual = await http.get("/api/assinaturas/atual");
  assert.equal(atual.status, 200);
  assert.equal(atual.corpo.assinatura.situacao, "active");
  assert.ok(atual.corpo.assinatura.periodo_inicio);
  assert.ok(atual.corpo.assinatura.pagamento_atual);
  assert.equal(atual.corpo.assinatura.pagamento_atual.situacao, "pending");

  const confirmados = await consultar(
    "SELECT situacao FROM pagamentos WHERE assinatura_id = $1 AND situacao = 'confirmed'",
    [contrato.corpo.assinatura.id]
  );
  assert.equal(confirmados.rowCount, 1);

  const cancelamento = await http.post("/api/assinaturas/atual/cancelar");
  assert.equal(cancelamento.status, 200);
  assert.equal(cancelamento.corpo.assinatura.situacao, "cancel_scheduled");
  assert.equal(cancelamento.corpo.assinatura.cancelar_no_fim, true);

  const futuros = await consultar(
    `SELECT count(*)::int AS total FROM pagamentos
     WHERE assinatura_id = $1 AND situacao = 'pending'`,
    [contrato.corpo.assinatura.id]
  );
  assert.equal(futuros.rows[0].total, 0);
  assert.equal(await contar("pagamentos"), 2);
});

test("assinatura cancelada nao volta a ativa por UPDATE direto", async () => {
  const plano = await criarPlanoDireto();
  await clienteComSessao("terminal@ciclo.local");
  const contrato = await http.post("/api/assinaturas", { plano_id: plano.id });
  await http.post("/api/assinaturas/atual/cancelar");

  await assert.rejects(
    consultar("UPDATE assinaturas SET situacao = 'active' WHERE id = $1", [
      contrato.corpo.assinatura.id,
    ]),
    /Transicao de assinatura invalida/
  );
});

test("cliente so enxerga as proprias assinaturas", async () => {
  const plano = await criarPlanoDireto();
  await clienteComSessao("dono@ciclo.local");
  await http.post("/api/assinaturas", { plano_id: plano.id });
  const minhas = await http.get("/api/assinaturas");
  assert.equal(minhas.status, 200);
  assert.equal(minhas.corpo.assinaturas.length, 1);

  http.limparSessao();
  await clienteComSessao("sem-assinatura@ciclo.local");
  const vazias = await http.get("/api/assinaturas");
  assert.equal(vazias.status, 200);
  assert.equal(vazias.corpo.assinaturas.length, 0);
});

test("rotas de assinatura exigem autenticacao", async () => {
  assert.equal((await http.get("/api/assinaturas")).status, 401);
  assert.equal((await http.get("/api/assinaturas/atual")).status, 401);
  assert.equal((await http.post("/api/assinaturas", { plano_id: "x" })).status, 401);
});
