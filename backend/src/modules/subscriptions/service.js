import { consultar, comTransacao } from "../../shared/db.js";
import { erroConflito, erroNaoEncontrado, erroRegra } from "../../shared/errors.js";
import { sha256 } from "../../shared/security.js";
import { provedorAtivoEhSimulador } from "../../integrations/payments/index.js";
import { auditar } from "../audit/audit.js";
import { obterClientePorUsuario } from "../customers/service.js";
import { obterPlano } from "../plans/service.js";
import {
  adicionarPeriodo,
  dataISO,
  gerarCobrancaSimulada,
  inserirPagamento,
} from "../payments/billing.js";

const ABERTAS = ["pending_checkout", "active", "past_due", "cancel_scheduled"];

export async function contratar(usuarioId, planoId, contexto) {
  if (!provedorAtivoEhSimulador()) {
    throw erroRegra(
      "O provedor de pagamento externo esta desabilitado. Use o simulador.",
      "provedor_desabilitado"
    );
  }

  const cliente = await obterClientePorUsuario(usuarioId);

  const { rows: usuarios } = await consultar(
    "SELECT email_verificado_em FROM usuarios WHERE id = $1",
    [usuarioId]
  );
  if (!usuarios[0]?.email_verificado_em) {
    throw erroRegra(
      "Confirme seu e-mail antes de contratar uma assinatura.",
      "email_nao_verificado"
    );
  }

  const plano = await obterPlano(planoId);
  if (!plano.ativo) {
    throw erroRegra("Este plano nao esta disponivel para contratacao.", "plano_inativo");
  }

  const inicio = new Date();
  const fim = adicionarPeriodo(inicio, plano.periodicidade);
  const simulada = provedorAtivoEhSimulador() ? gerarCobrancaSimulada() : null;

  try {
    const resultado = await comTransacao(async (client) => {
      const { rows } = await client.query(
        `INSERT INTO assinaturas
           (cliente_id, plano_id, situacao, plano_nome, preco_centavos, periodicidade,
            periodo_inicio, periodo_fim)
         VALUES ($1, $2, 'pending_checkout', $3, $4, $5, $6, $7)
         RETURNING *`,
        [cliente.id, plano.id, plano.nome, plano.preco_centavos, plano.periodicidade, inicio, fim]
      );

      const assinatura = rows[0];
      const pagamento = await inserirPagamento(client, {
        clienteId: cliente.id,
        assinaturaId: assinatura.id,
        valorCentavos: plano.preco_centavos,
        vencimento: dataISO(inicio),
        periodoInicio: inicio,
        periodoFim: fim,
        provedor: "simulator",
        idExterno: simulada?.idExterno ?? null,
        tokenCheckoutHash: simulada ? sha256(simulada.tokenCheckout) : null,
        tokenCheckoutExpiraEm: simulada?.tokenCheckoutExpiraEm ?? null,
      });

      await auditar(client, {
        atorUsuarioId: usuarioId,
        atorPapel: contexto.papel,
        acao: "assinatura.contratada",
        entidadeTipo: "assinatura",
        entidadeId: assinatura.id,
        metadados: {
          plano_id: plano.id,
          plano_nome: plano.nome,
          preco_centavos: plano.preco_centavos,
          periodicidade: plano.periodicidade,
          pagamento_id: pagamento?.id ?? null,
        },
        ip: contexto.ip,
      });

      return { assinatura, pagamento };
    });

    return {
      ...resultado,
      // O token vai embutido na URL de checkout e nao e devolvido em campo
      // separado, para reduzir a superficie de exposicao.
      checkout: simulada ? { url: `/checkout?token=${simulada.tokenCheckout}` } : null,
    };
  } catch (erro) {
    if (erro.code === "23505") {
      throw erroConflito("Ja existe uma assinatura em andamento para este cliente.");
    }
    throw erro;
  }
}

export async function obterAtual(clienteId) {
  const { rows } = await consultar(
    `SELECT a.*,
            (SELECT row_to_json(p) FROM (
               SELECT id, valor_centavos, situacao, vencimento, periodo_inicio, periodo_fim, confirmado_em
               FROM pagamentos WHERE assinatura_id = a.id
               ORDER BY (situacao IN ('pending', 'overdue')) DESC, criado_em DESC
               LIMIT 1
             ) p) AS pagamento_atual
     FROM assinaturas a
     WHERE a.cliente_id = $1 AND a.situacao = ANY($2)
     ORDER BY a.criado_em DESC
     LIMIT 1`,
    [clienteId, ABERTAS]
  );
  return rows[0] ?? null;
}

export async function listarDoCliente(clienteId, { limite = 50 } = {}) {
  const { rows } = await consultar(
    `SELECT id, plano_nome, preco_centavos, periodicidade, situacao,
            periodo_inicio, periodo_fim, cancelar_no_fim, ativada_em,
            cancelada_em, encerrada_em, criado_em
     FROM assinaturas WHERE cliente_id = $1
     ORDER BY criado_em DESC LIMIT $2`,
    [clienteId, Math.min(Math.max(limite, 1), 100)]
  );
  return rows;
}

export async function listarAdmin({ situacao, limite = 50, deslocamento = 0 }) {
  const filtros = [];
  const parametros = [];
  if (situacao) {
    parametros.push(situacao);
    filtros.push(`a.situacao = $${parametros.length}`);
  }
  parametros.push(Math.min(Math.max(limite, 1), 100), Math.max(deslocamento, 0));

  const { rows } = await consultar(
    `SELECT a.id, a.situacao, a.plano_nome, a.preco_centavos, a.periodicidade,
            a.periodo_inicio, a.periodo_fim, a.cancelar_no_fim, a.criado_em,
            c.id AS cliente_id, c.nome_completo, u.email
     FROM assinaturas a
     JOIN clientes c ON c.id = a.cliente_id
     JOIN usuarios u ON u.id = c.usuario_id
     ${filtros.length ? `WHERE ${filtros.join(" AND ")}` : ""}
     ORDER BY a.criado_em DESC
     LIMIT $${parametros.length - 1} OFFSET $${parametros.length}`,
    parametros
  );
  return rows;
}

async function aplicarCancelamento(client, assinatura, { atorUsuarioId, atorPapel, ip }) {
  let atualizada;
  let imediato = false;

  if (assinatura.situacao === "pending_checkout") {
    imediato = true;
    ({ rows: atualizada } = await client.query(
      `UPDATE assinaturas
       SET situacao = 'canceled', cancelada_em = now(), encerrada_em = now()
       WHERE id = $1 RETURNING *`,
      [assinatura.id]
    ));
    await client.query(
      `UPDATE pagamentos SET situacao = 'canceled', cancelado_em = now()
       WHERE assinatura_id = $1 AND situacao IN ('pending', 'overdue')`,
      [assinatura.id]
    );
  } else {
    ({ rows: atualizada } = await client.query(
      `UPDATE assinaturas
       SET situacao = 'cancel_scheduled', cancelar_no_fim = true, cancelada_em = now()
       WHERE id = $1 RETURNING *`,
      [assinatura.id]
    ));
    // Nao gera novas cobrancas: a renovacao futura e cancelada agora,
    // preservando eventuais faturas do ciclo corrente.
    await client.query(
      `UPDATE pagamentos SET situacao = 'canceled', cancelado_em = now()
       WHERE assinatura_id = $1 AND situacao = 'pending'
         AND periodo_inicio >= $2`,
      [assinatura.id, assinatura.periodo_fim]
    );
  }

  await auditar(client, {
    atorUsuarioId,
    atorPapel,
    acao: imediato ? "assinatura.cancelada" : "assinatura.cancelamento_agendado",
    entidadeTipo: "assinatura",
    entidadeId: assinatura.id,
    metadados: {
      situacao_anterior: assinatura.situacao,
      periodo_fim: assinatura.periodo_fim,
    },
    ip,
  });

  return atualizada[0];
}

export async function cancelarDoCliente(usuarioId, contexto) {
  const cliente = await obterClientePorUsuario(usuarioId);

  return comTransacao(async (client) => {
    const { rows } = await client.query(
      `SELECT * FROM assinaturas
       WHERE cliente_id = $1 AND situacao = ANY($2)
       FOR UPDATE`,
      [cliente.id, ABERTAS]
    );
    if (!rows[0]) throw erroNaoEncontrado("Nenhuma assinatura em andamento.");
    if (rows[0].situacao === "cancel_scheduled") {
      return { assinatura: rows[0], ja_agendado: true };
    }
    const assinatura = await aplicarCancelamento(client, rows[0], {
      atorUsuarioId: usuarioId,
      atorPapel: contexto.papel,
      ip: contexto.ip,
    });
    return { assinatura, ja_agendado: false };
  });
}

export async function cancelarPorAdmin(assinaturaId, contexto) {
  return comTransacao(async (client) => {
    const { rows } = await client.query(
      "SELECT * FROM assinaturas WHERE id = $1 FOR UPDATE",
      [assinaturaId]
    );
    if (!rows[0]) throw erroNaoEncontrado("Assinatura nao encontrada.");
    if (!ABERTAS.includes(rows[0].situacao)) {
      throw erroRegra("Assinatura ja esta encerrada.", "assinatura_encerrada");
    }
    if (rows[0].situacao === "cancel_scheduled") {
      return { assinatura: rows[0], ja_agendado: true };
    }
    const assinatura = await aplicarCancelamento(client, rows[0], {
      atorUsuarioId: contexto.usuarioId,
      atorPapel: "admin",
      ip: contexto.ip,
    });
    return { assinatura, ja_agendado: false };
  });
}
