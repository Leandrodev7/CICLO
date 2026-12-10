import test, { after, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { iniciarServidor } from "../helpers/app.js";
import { limparBanco, consultar } from "../helpers/db.js";
import { criarClienteDireto, criarPlanoDireto } from "../helpers/fixtures.js";
import { encerrarCiclos } from "../../src/jobs/worker.js";
import { marcarVencidos } from "../../src/modules/payments/service.js";

let servidor;

before(async () => {
  servidor = await iniciarServidor();
});

beforeEach(async () => {
  await limparBanco();
});

after(async () => {
  await servidor.fechar();
});

async function assinatura({ situacao, periodoInicio, periodoFim, cancelarNoFim = false }) {
  const cliente = await criarClienteDireto({ email: `job_${Date.now()}@ciclo.local` });
  const plano = await criarPlanoDireto();
  const { rows } = await consultar(
    `INSERT INTO assinaturas
       (cliente_id, plano_id, situacao, plano_nome, preco_centavos, periodicidade,
        periodo_inicio, periodo_fim, cancelar_no_fim, ativada_em)
     VALUES ($1, $2, $3, $4, $5, 'mensal', $6, $7, $8, now())
     RETURNING *`,
    [
      cliente.clienteId,
      plano.id,
      situacao,
      plano.nome,
      plano.preco_centavos,
      periodoInicio,
      periodoFim,
      cancelarNoFim,
    ]
  );
  return { cliente, plano, assinatura: rows[0] };
}

test("rotina marca cobrancas vencidas e assinatura como inadimplente", async () => {
  const { assinatura: a, cliente, plano } = await assinatura({
    situacao: "active",
    periodoInicio: new Date(Date.now() - 40 * 86400_000),
    periodoFim: new Date(Date.now() + 10 * 86400_000),
  });
  const pagamento = await consultar(
    `INSERT INTO pagamentos
       (cliente_id, assinatura_id, valor_centavos, situacao, vencimento,
        periodo_inicio, periodo_fim, provedor)
     VALUES ($1, $2, $3, 'pending', current_date - 1, now(), now() + interval '10 days', 'simulator')
     RETURNING id`,
    [cliente.clienteId, a.id, plano.preco_centavos]
  );

  assert.equal(await marcarVencidos(), 1);

  const pago = await consultar("SELECT situacao FROM pagamentos WHERE id = $1", [
    pagamento.rows[0].id,
  ]);
  assert.equal(pago.rows[0].situacao, "overdue");

  const assinaturaAtual = await consultar(
    "SELECT situacao FROM assinaturas WHERE id = $1",
    [a.id]
  );
  assert.equal(assinaturaAtual.rows[0].situacao, "past_due");
});

test("rotina encerra cancelamento agendado no fim do periodo", async () => {
  const { assinatura: a } = await assinatura({
    situacao: "cancel_scheduled",
    periodoInicio: new Date(Date.now() - 40 * 86400_000),
    periodoFim: new Date(Date.now() - 86400_000),
    cancelarNoFim: true,
  });

  const resultado = await encerrarCiclos();
  assert.equal(resultado.encerradas, 1);

  const atual = await consultar(
    "SELECT situacao, encerrada_em FROM assinaturas WHERE id = $1",
    [a.id]
  );
  assert.equal(atual.rows[0].situacao, "canceled");
  assert.ok(atual.rows[0].encerrada_em);
});

test("rotina expira assinaturas antigas e cancela cobrancas abertas", async () => {
  const { assinatura: a, cliente, plano } = await assinatura({
    situacao: "past_due",
    periodoInicio: new Date(Date.now() - 60 * 86400_000),
    periodoFim: new Date(Date.now() - 10 * 86400_000),
  });
  const pagamento = await consultar(
    `INSERT INTO pagamentos
       (cliente_id, assinatura_id, valor_centavos, situacao, vencimento,
        periodo_inicio, periodo_fim, provedor)
     VALUES ($1, $2, $3, 'overdue', current_date - 10, now() - interval '60 days',
             now() - interval '10 days', 'simulator')
     RETURNING id`,
    [cliente.clienteId, a.id, plano.preco_centavos]
  );

  const resultado = await encerrarCiclos();
  assert.equal(resultado.expiradas, 1);

  const atual = await consultar("SELECT situacao FROM assinaturas WHERE id = $1", [
    a.id,
  ]);
  assert.equal(atual.rows[0].situacao, "expired");

  const aberto = await consultar("SELECT situacao FROM pagamentos WHERE id = $1", [
    pagamento.rows[0].id,
  ]);
  assert.equal(aberto.rows[0].situacao, "canceled");
});
