import test, { after, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { iniciarServidor } from "../helpers/app.js";
import { criarHttp } from "../helpers/http.js";
import { limparBanco, consultar, contar } from "../helpers/db.js";
import {
  criarAdminDireto,
  criarClienteDireto,
  criarPlanoDireto,
  pagamentoDoToken,
  tokenDoCheckout,
} from "../helpers/fixtures.js";
import { loginAdmin, loginCliente } from "../helpers/sessao.js";
import { eventoAssinado, enviarWebhook } from "../helpers/webhook.js";
import { assinar, montarEvento } from "../../src/integrations/payments/simulator/provider.js";
import {
  processarEventos,
  recuperarEventosTravados,
  reprocessarEvento,
} from "../../src/modules/webhooks/service.js";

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

async function criarContrato({ email = "pagador@ciclo.local", preco = 4900 } = {}) {
  const plano = await criarPlanoDireto({ precoCentavos: preco });
  const cliente = await criarClienteDireto({ email });
  await loginCliente(http, cliente);
  const contrato = await http.post("/api/assinaturas", { plano_id: plano.id });
  assert.equal(contrato.status, 201);
  const token = tokenDoCheckout(contrato.corpo.checkout?.url);
  assert.ok(token);
  const pagamento = await pagamentoDoToken(token);
  assert.ok(pagamento);
  return { cliente, plano, contrato: contrato.corpo, pagamento, token };
}

async function eventoPorId(idEvento) {
  const { rows } = await consultar(
    "SELECT * FROM eventos_provedor WHERE id_evento_externo = $1",
    [idEvento]
  );
  return rows[0] ?? null;
}

test("checkout nao confirma pagamento antes do evento ser processado", async () => {
  const { token, pagamento } = await criarContrato();

  const resumo = await http.get(`/api/checkout/${token}`);
  assert.equal(resumo.status, 200);
  assert.equal(resumo.corpo.pagamento.situacao, "pending");

  const simulacao = await http.post(`/api/checkout/${token}/simular`, {
    resultado: "aprovado",
  });
  assert.equal(simulacao.status, 202);

  const antes = await consultar("SELECT situacao FROM pagamentos WHERE id = $1", [
    pagamento.id,
  ]);
  assert.equal(antes.rows[0].situacao, "pending");

  const processados = await processarEventos({ limite: 10 });
  assert.equal(processados.length, 1);
  assert.equal(processados[0].situacao, "processed");

  const depois = await consultar("SELECT situacao FROM pagamentos WHERE id = $1", [
    pagamento.id,
  ]);
  assert.equal(depois.rows[0].situacao, "confirmed");
});

test("checkout inexistente e token malformado retornam 404", async () => {
  assert.equal((await http.get("/api/checkout/token-que-nao-existe-123")).status, 404);
  assert.equal((await http.get("/api/checkout/curto")).status, 422);
});

test("webhook com assinatura invalida e rejeitado sem persistir", async () => {
  const evento = eventoAssinado({
    tipo: "payment.confirmed",
    idExterno: "sim_inexistente",
  });
  const resposta = await enviarWebhook(http, evento, { assinatura: "0".repeat(64) });
  assert.equal(resposta.status, 401);
  assert.equal(await contar("eventos_provedor"), 0);
});

test("evento duplicado e persistido uma vez e nao duplica efeito financeiro", async () => {
  const { contrato, pagamento } = await criarContrato();
  const evento = eventoAssinado({
    tipo: "payment.confirmed",
    idExterno: pagamento.id_externo,
  });

  const primeira = await enviarWebhook(http, evento);
  const segunda = await enviarWebhook(http, evento);
  assert.equal(primeira.status, 200);
  assert.equal(primeira.corpo.duplicado, false);
  assert.equal(segunda.status, 200);
  assert.equal(segunda.corpo.duplicado, true);

  const idEvento = JSON.parse(evento.corpo).id;
  assert.equal(
    (
      await consultar(
        "SELECT count(*)::int AS total FROM eventos_provedor WHERE id_evento_externo = $1",
        [idEvento]
      )
    ).rows[0].total,
    1
  );

  await processarEventos({ limite: 10 });
  await processarEventos({ limite: 10 });

  const confirmados = await consultar(
    "SELECT count(*)::int AS total FROM pagamentos WHERE assinatura_id = $1 AND situacao = 'confirmed'",
    [contrato.assinatura.id]
  );
  assert.equal(confirmados.rows[0].total, 1);
  assert.equal(await contar("pagamentos"), 2); // ciclo atual + renovacao
  assert.equal(
    (
      await consultar(
        "SELECT count(*)::int AS total FROM auditoria WHERE acao = 'pagamento.confirmado'"
      )
    ).rows[0].total,
    1
  );
});

test("webhook persiste apenas a allowlist e mantem HMAC/replay", async () => {
  const { pagamento } = await criarContrato();

  const base = montarEvento({
    tipo: "payment.confirmed",
    idExterno: pagamento.id_externo,
  });
  const corpoCompleto = {
    ...base,
    valor_centavos: pagamento.valor_centavos,
    customer: {
      name: "Ana Demo",
      email: "ana@exemplo.local",
      document: "123.456.789-01",
    },
    card: {
      holder: "Ana Demo",
      number: "4111 1111 1111 1111",
      cvv: "123",
    },
    metadata: { segredo: "nao-persistir" },
  };
  const corpo = JSON.stringify(corpoCompleto);
  const assinatura = assinar(corpo);

  const primeira = await http.enviar("POST", "/api/webhooks/simulator", corpo, {
    cabecalhos: {
      "content-type": "application/json",
      "x-ciclo-signature": assinatura,
    },
  });
  assert.equal(primeira.status, 200);
  assert.equal(primeira.corpo.duplicado, false);

  const registro = await eventoPorId(base.id);
  assert.deepEqual(registro.payload, {
    id: base.id,
    type: "payment.confirmed",
    external_id: pagamento.id_externo,
    occurred_at: base.occurred_at,
    valor_centavos: pagamento.valor_centavos,
  });

  // Nenhum campo sensivel do corpo cru chega ao banco.
  const payloadBruto = JSON.stringify(registro.payload);
  for (const proibido of [
    "4111",
    "cvv",
    "123.456.789-01",
    "ana@exemplo.local",
    "nao-persistir",
  ]) {
    assert.equal(payloadBruto.includes(proibido), false, `payload vazou: ${proibido}`);
  }

  // Replay identico: idempotente, sem novo evento e sem alterar o payload.
  const segunda = await http.enviar("POST", "/api/webhooks/simulator", corpo, {
    cabecalhos: {
      "content-type": "application/json",
      "x-ciclo-signature": assinatura,
    },
  });
  assert.equal(segunda.status, 200);
  assert.equal(segunda.corpo.duplicado, true);
  assert.equal(await contar("eventos_provedor"), 1);
  assert.deepEqual((await eventoPorId(base.id)).payload, registro.payload);

  // O HMAC cobre os bytes crus: alterar um caractere invalida a assinatura.
  const adulterado = corpo.replace("Ana Demo", "Ana Dem0");
  const terceira = await http.enviar("POST", "/api/webhooks/simulator", adulterado, {
    cabecalhos: {
      "content-type": "application/json",
      "x-ciclo-signature": assinatura,
    },
  });
  assert.equal(terceira.status, 401);
  assert.equal(await contar("eventos_provedor"), 1);
});

test("eventos simultaneos e conflitantes nao duplicam confirmacao", async () => {
  const { contrato, pagamento } = await criarContrato();

  const mesmo = eventoAssinado({
    tipo: "payment.confirmed",
    idExterno: pagamento.id_externo,
  });
  const [a, b] = await Promise.all([enviarWebhook(http, mesmo), enviarWebhook(http, mesmo)]);
  assert.deepEqual([a.status, b.status], [200, 200]);
  assert.equal([a.corpo.duplicado, b.corpo.duplicado].filter(Boolean).length, 1);

  const outro = eventoAssinado({
    tipo: "payment.confirmed",
    idExterno: pagamento.id_externo,
  });
  await enviarWebhook(http, outro);

  await Promise.all([
    processarEventos({ limite: 5 }),
    processarEventos({ limite: 5 }),
  ]);

  const confirmados = await consultar(
    "SELECT count(*)::int AS total FROM pagamentos WHERE assinatura_id = $1 AND situacao = 'confirmed'",
    [contrato.assinatura.id]
  );
  assert.equal(confirmados.rows[0].total, 1);
  assert.equal(await contar("pagamentos"), 2);
  assert.equal(
    (
      await consultar(
        "SELECT count(*)::int AS total FROM auditoria WHERE acao = 'pagamento.confirmado'"
      )
    ).rows[0].total,
    1
  );
});

test("eventos fora de ordem sao aplicados sem regressao de estado", async () => {
  const { contrato, pagamento } = await criarContrato();

  const vencido = eventoAssinado({
    tipo: "payment.overdue",
    idExterno: pagamento.id_externo,
  });
  await enviarWebhook(http, vencido);
  await processarEventos({ limite: 10 });
  let atual = await consultar("SELECT situacao FROM pagamentos WHERE id = $1", [
    pagamento.id,
  ]);
  assert.equal(atual.rows[0].situacao, "overdue");

  const confirmado = eventoAssinado({
    tipo: "payment.confirmed",
    idExterno: pagamento.id_externo,
  });
  await enviarWebhook(http, confirmado);
  await processarEventos({ limite: 10 });
  atual = await consultar("SELECT situacao FROM pagamentos WHERE id = $1", [
    pagamento.id,
  ]);
  assert.equal(atual.rows[0].situacao, "confirmed");

  // Evento atrasado de cancelamento nao pode reverter um pagamento confirmado.
  const cancelado = eventoAssinado({
    tipo: "payment.canceled",
    idExterno: pagamento.id_externo,
  });
  await enviarWebhook(http, cancelado);
  const resultados = await processarEventos({ limite: 10 });
  assert.equal(resultados[0].situacao, "processed");
  atual = await consultar("SELECT situacao FROM pagamentos WHERE id = $1", [
    pagamento.id,
  ]);
  assert.equal(atual.rows[0].situacao, "confirmed");

  const assinatura = await consultar("SELECT situacao FROM assinaturas WHERE id = $1", [
    contrato.assinatura.id,
  ]);
  assert.equal(assinatura.rows[0].situacao, "active");
});

test("erro de negocio vira ignored e nao e reprocessado automaticamente", async () => {
  const evento = eventoAssinado({
    tipo: "payment.confirmed",
    idExterno: "sim_pagamento_inexistente",
  });
  await enviarWebhook(http, evento);
  const resultados = await processarEventos({ limite: 10 });
  assert.equal(resultados[0].situacao, "ignored");

  const registro = await eventoPorId(JSON.parse(evento.corpo).id);
  assert.equal(registro.situacao, "ignored");
  assert.equal(registro.resultado, "pagamento_desconhecido");

  const novamente = await processarEventos({ limite: 10 });
  assert.equal(novamente.length, 0);
});

test("falha transitoria gera retry e reprocessamento seguro", async () => {
  const { pagamento } = await criarContrato();
  const admin = await criarAdminDireto({ email: "admin@ciclo.local" });

  await consultar(`
    CREATE OR REPLACE FUNCTION teste_falha_confirmacao() RETURNS trigger AS $$
    BEGIN
      RAISE EXCEPTION 'falha transitoria de teste';
    END;
    $$ LANGUAGE plpgsql
  `);
  await consultar(`
    CREATE TRIGGER teste_falha_confirmacao
      BEFORE INSERT ON auditoria
      FOR EACH ROW WHEN (NEW.acao = 'pagamento.confirmado')
      EXECUTE FUNCTION teste_falha_confirmacao()
  `);

  const evento = eventoAssinado({
    tipo: "payment.confirmed",
    idExterno: pagamento.id_externo,
  });

  try {
    await enviarWebhook(http, evento);
    const resultados = await processarEventos({ limite: 10 });
    assert.equal(resultados[0].situacao, "failed");

    const falho = await eventoPorId(JSON.parse(evento.corpo).id);
    assert.equal(falho.situacao, "failed");
    assert.equal(falho.resultado, "erro_transitorio");
    assert.ok(falho.tentativas >= 1);
    assert.ok(new Date(falho.proxima_tentativa_em).getTime() > Date.now());

    const pagamentoAinda = await consultar(
      "SELECT situacao FROM pagamentos WHERE id = $1",
      [pagamento.id]
    );
    assert.equal(pagamentoAinda.rows[0].situacao, "pending");
  } finally {
    await consultar("DROP TRIGGER IF EXISTS teste_falha_confirmacao ON auditoria");
    await consultar("DROP FUNCTION IF EXISTS teste_falha_confirmacao()");
  }

  await reprocessarEvento(
    (await eventoPorId(JSON.parse(evento.corpo).id)).id,
    { usuarioId: admin.usuarioId, ip: "127.0.0.1" }
  );

  const resultados = await processarEventos({ limite: 10 });
  assert.equal(resultados[0].situacao, "processed");

  const pago = await consultar("SELECT situacao FROM pagamentos WHERE id = $1", [
    pagamento.id,
  ]);
  assert.equal(pago.rows[0].situacao, "confirmed");
});

test("evento travado em processing e recuperado apos reinicio", async () => {
  const { pagamento } = await criarContrato();
  const evento = eventoAssinado({
    tipo: "payment.confirmed",
    idExterno: pagamento.id_externo,
  });
  await enviarWebhook(http, evento);
  const idEvento = JSON.parse(evento.corpo).id;

  await consultar(
    `UPDATE eventos_provedor
     SET situacao = 'processing', processando_desde = now() - interval '10 minutes'
     WHERE id_evento_externo = $1`,
    [idEvento]
  );

  assert.equal(await recuperarEventosTravados(), 1);
  assert.equal((await eventoPorId(idEvento)).situacao, "pending");

  const resultados = await processarEventos({ limite: 10 });
  assert.equal(resultados[0].situacao, "processed");
  assert.equal(
    (await eventoPorId(idEvento)).situacao,
    "processed"
  );
});

test("estorno por admin cancela assinatura e cobrancas futuras", async () => {
  const { contrato, pagamento, token } = await criarContrato();
  await http.post(`/api/checkout/${token}/simular`, {
    resultado: "aprovado",
  });
  await processarEventos({ limite: 10 });

  const admin = await criarAdminDireto({ email: "admin@ciclo.local" });
  http.limparSessao();
  await loginAdmin(http, admin);

  const estorno = await http.post(`/api/admin/pagamentos/${pagamento.id}/estornar`);
  assert.equal(estorno.status, 202);

  await processarEventos({ limite: 10 });

  const pago = await consultar("SELECT situacao FROM pagamentos WHERE id = $1", [
    pagamento.id,
  ]);
  assert.equal(pago.rows[0].situacao, "refunded");

  const assinatura = await consultar("SELECT situacao FROM assinaturas WHERE id = $1", [
    contrato.assinatura.id,
  ]);
  assert.equal(assinatura.rows[0].situacao, "canceled");

  const abertos = await consultar(
    `SELECT count(*)::int AS total FROM pagamentos
     WHERE assinatura_id = $1 AND situacao IN ('pending', 'overdue')`,
    [contrato.assinatura.id]
  );
  assert.equal(abertos.rows[0].total, 0);

  const auditoria = await consultar(
    "SELECT acao FROM auditoria WHERE acao IN ('pagamento.estorno_solicitado', 'pagamento.estornado') ORDER BY id"
  );
  assert.deepEqual(auditoria.rows.map((r) => r.acao), [
    "pagamento.estorno_solicitado",
    "pagamento.estornado",
  ]);
});

test("cliente gera novo checkout para cobranca em aberto", async () => {
  const { contrato, pagamento } = await criarContrato();

  const gerado = await http.post(`/api/pagamentos/${pagamento.id}/checkout`);
  assert.equal(gerado.status, 201);
  assert.ok(gerado.corpo.checkout.url.startsWith("/checkout?token="));
  const tokenGerado = tokenDoCheckout(gerado.corpo.checkout.url);
  assert.ok(tokenGerado);

  const resumo = await http.get(`/api/checkout/${tokenGerado}`);
  assert.equal(resumo.status, 200);
  assert.equal(resumo.corpo.pagamento.situacao, "pending");

  const outro = await criarContrato({ email: "intruso-checkout@ciclo.local" });
  await loginCliente(http, (await criarClienteDireto({ email: "x@ciclo.local" })));
  const alheio = await http.post(`/api/pagamentos/${outro.pagamento.id}/checkout`);
  assert.equal(alheio.status, 404);
  void contrato;
});

test("token consumido nao permite novo estorno pelo checkout", async () => {
  const { contrato, pagamento, token } = await criarContrato();
  await http.post(`/api/checkout/${token}/simular`, {
    resultado: "aprovado",
  });
  await processarEventos({ limite: 10 });

  const estorno = await http.post(`/api/checkout/${token}/simular`, {
    resultado: "estornado",
  });
  assert.equal(estorno.status, 404);
  await processarEventos({ limite: 10 });

  const atual = await consultar("SELECT situacao FROM pagamentos WHERE id = $1", [
    pagamento.id,
  ]);
  assert.equal(atual.rows[0].situacao, "confirmed");

  const assinatura = await consultar("SELECT situacao FROM assinaturas WHERE id = $1", [
    contrato.assinatura.id,
  ]);
  assert.equal(assinatura.rows[0].situacao, "active");
});

test("cliente nao acessa pagamento de outro cliente (IDOR)", async () => {
  const a = await criarContrato({ email: "a@ciclo.local" });
  const b = await criarContrato({ email: "b@ciclo.local" });

  await loginCliente(http, a.cliente);
  const proprio = await http.get(`/api/pagamentos/${a.pagamento.id}`);
  assert.equal(proprio.status, 200);
  const alheio = await http.get(`/api/pagamentos/${b.pagamento.id}`);
  assert.equal(alheio.status, 404);

  const lista = await http.get("/api/pagamentos");
  assert.equal(lista.status, 200);
  assert.ok(lista.corpo.pagamentos.every((p) => p.cliente_id === a.cliente.clienteId));
});
