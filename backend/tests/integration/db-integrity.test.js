import test, { after, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { iniciarServidor } from "../helpers/app.js";
import { limparBanco, consultar } from "../helpers/db.js";
import {
  criarAdminDireto,
  criarClienteDireto,
  criarPlanoDireto,
} from "../helpers/fixtures.js";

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

async function pagamentoBase({ situacao = "pending" } = {}) {
  const cliente = await criarClienteDireto({ email: `db_${Date.now()}@ciclo.local` });
  const plano = await criarPlanoDireto();
  const { rows } = await consultar(
    `INSERT INTO assinaturas
       (cliente_id, plano_id, situacao, plano_nome, preco_centavos, periodicidade,
        periodo_inicio, periodo_fim)
     VALUES ($1, $2, 'active', $3, $4, 'mensal', now(), now() + interval '30 days')
     RETURNING *`,
    [cliente.clienteId, plano.id, plano.nome, plano.preco_centavos]
  );
  const assinatura = rows[0];
  const pagamento = await consultar(
    `INSERT INTO pagamentos
       (cliente_id, assinatura_id, valor_centavos, situacao, vencimento,
        periodo_inicio, periodo_fim, provedor, id_externo)
     VALUES ($1, $2, $3, 'pending', current_date, now(), now() + interval '30 days',
             'simulator', $4)
     RETURNING *`,
    [cliente.clienteId, assinatura.id, plano.preco_centavos, `sim_${Date.now()}`]
  );
  if (situacao === "confirmed") {
    await consultar(
      "UPDATE pagamentos SET situacao = 'confirmed', confirmado_em = now() WHERE id = $1",
      [pagamento.rows[0].id]
    );
  }
  return { cliente, plano, assinatura, pagamento: pagamento.rows[0] };
}

test("pagamento confirmado e imutavel e nao pode ser excluido", async () => {
  const { pagamento } = await pagamentoBase({ situacao: "confirmed" });

  await assert.rejects(
    consultar("UPDATE pagamentos SET valor_centavos = 1 WHERE id = $1", [pagamento.id]),
    /imutavel/
  );
  await assert.rejects(
    consultar("UPDATE pagamentos SET assinatura_id = gen_random_uuid() WHERE id = $1", [
      pagamento.id,
    ]),
    /imutavel|violates foreign key|chave estrangeira/i
  );
  await assert.rejects(
    consultar("DELETE FROM pagamentos WHERE id = $1", [pagamento.id]),
    /nao podem ser excluidos/
  );

  await assert.rejects(
    consultar("UPDATE pagamentos SET situacao = 'pending' WHERE id = $1", [pagamento.id]),
    /Transicao de pagamento invalida/
  );
});

test("pagamento estornado e terminal", async () => {
  const { pagamento } = await pagamentoBase({ situacao: "confirmed" });
  await consultar(
    "UPDATE pagamentos SET situacao = 'refunded', estornado_em = now() WHERE id = $1",
    [pagamento.id]
  );

  await assert.rejects(
    consultar("UPDATE pagamentos SET situacao = 'confirmed' WHERE id = $1", [pagamento.id]),
    /Transicao de pagamento invalida|terminal/
  );
});

test("transicoes de pagamento invalidas sao bloqueadas pelo banco", async () => {
  const { pagamento } = await pagamentoBase();
  await assert.rejects(
    consultar("UPDATE pagamentos SET situacao = 'refunded' WHERE id = $1", [pagamento.id]),
    /Transicao de pagamento invalida/
  );
});

test("assinatura e evento nao podem ser excluidos fisicamente", async () => {
  const { assinatura } = await pagamentoBase();
  await assert.rejects(
    consultar("DELETE FROM assinaturas WHERE id = $1", [assinatura.id]),
    /nao podem ser excluidos/
  );

  const evento = await consultar(
    `INSERT INTO eventos_provedor (provedor, id_evento_externo, tipo, payload, assinatura_valida)
     VALUES ('simulator', 'evt_db_1', 'payment.confirmed', '{}'::jsonb, true)
     RETURNING id`
  );
  await assert.rejects(
    consultar("DELETE FROM eventos_provedor WHERE id = $1", [evento.rows[0].id]),
    /nao podem ser excluidos/
  );
});

test("auditoria e imutavel e nao aceita TRUNCATE", async () => {
  await consultar(
    "INSERT INTO auditoria (acao, entidade_tipo, metadados) VALUES ('teste', 'teste', '{}'::jsonb)"
  );
  await assert.rejects(
    consultar("UPDATE auditoria SET acao = 'outra'"),
    /imutaveis/
  );
  await assert.rejects(consultar("DELETE FROM auditoria"), /imutaveis/);
  await assert.rejects(consultar("TRUNCATE auditoria"), /imutaveis/);
});

test("evento do provedor tem unicidade por provedor e identificador externo", async () => {
  await consultar(
    `INSERT INTO eventos_provedor (provedor, id_evento_externo, tipo, payload, assinatura_valida)
     VALUES ('simulator', 'evt_unico', 'payment.confirmed', '{}'::jsonb, true)`
  );
  await assert.rejects(
    consultar(
      `INSERT INTO eventos_provedor (provedor, id_evento_externo, tipo, payload, assinatura_valida)
       VALUES ('simulator', 'evt_unico', 'payment.confirmed', '{}'::jsonb, true)`
    ),
    (erro) => erro.code === "23505"
  );
});

test("chave de idempotencia e unica por usuario", async () => {
  const admin = await criarAdminDireto({ email: "idem@ciclo.local" });
  const inserir = () =>
    consultar(
      `INSERT INTO chaves_idempotencia
         (usuario_id, chave, metodo, caminho, hash_requisicao, resposta_status, resposta_corpo)
       VALUES ($1, 'abc', 'POST', '/api/assinaturas', 'hash', 201, '{}'::jsonb)`,
      [admin.usuarioId]
    );
  await inserir();
  await assert.rejects(inserir(), (erro) => erro.code === "23505");
});

test("constraints monetarias e referencias sao protegidas", async () => {
  const cliente = await criarClienteDireto({ email: "fk@ciclo.local" });
  const plano = await criarPlanoDireto();

  await assert.rejects(
    consultar(
      `INSERT INTO planos (nome, preco_centavos, periodicidade)
       VALUES ('Preco Zero', 0, 'mensal')`
    ),
    /check constraint|preco_centavos/i
  );

  await assert.rejects(
    consultar(
      `INSERT INTO assinaturas
         (cliente_id, plano_id, situacao, plano_nome, preco_centavos, periodicidade,
          periodo_inicio, periodo_fim)
       VALUES ($1, $2, 'active', 'X', 100, 'mensal', now(), now() + interval '1 day')`,
      ["3f6f0f7e-3a2b-4c1d-8e9f-0123456789ab", plano.id]
    ),
    /foreign key|chave estrangeira|violates/i
  );

  assert.ok(cliente.clienteId);
  void servidor;
});
