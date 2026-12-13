import { ErroNegocio } from "../../shared/errors.js";
import { logger } from "../../shared/logger.js";
import { sha256 } from "../../shared/security.js";
import { auditar } from "../audit/audit.js";
import { adicionarPeriodo, dataISO, gerarCobrancaSimulada, inserirPagamento } from "./billing.js";
import { validarValorDoEvento } from "./valores.js";

function dataDoEvento(evento) {
  const bruto = evento.payload?.occurred_at;
  const data = bruto ? new Date(bruto) : new Date(evento.recebido_em ?? Date.now());
  return Number.isNaN(data.getTime()) ? new Date() : data;
}

function idExternoDoEvento(evento) {
  if (evento.provedor === "simulator") return evento.payload?.external_id ?? null;
  return evento.payload?.payment?.id ?? null;
}

async function bloquearPagamento(client, evento) {
  const idExterno = idExternoDoEvento(evento);
  if (!idExterno) throw new ErroNegocio("pagamento_sem_referencia");

  const { rows } = await client.query(
    `SELECT * FROM pagamentos WHERE provedor = $1 AND id_externo = $2 FOR UPDATE`,
    [evento.provedor, idExterno]
  );
  if (!rows[0]) throw new ErroNegocio("pagamento_desconhecido");
  return rows[0];
}

async function bloquearAssinatura(client, id) {
  const { rows } = await client.query(
    "SELECT * FROM assinaturas WHERE id = $1 FOR UPDATE",
    [id]
  );
  return rows[0] ?? null;
}

async function atualizarPagamento(client, id, situacao, campos = {}) {
  const colunas = ["situacao = $2"];
  const valores = [id, situacao];
  for (const [coluna, valor] of Object.entries(campos)) {
    valores.push(valor);
    colunas.push(`${coluna} = $${valores.length}`);
  }
  await client.query(
    `UPDATE pagamentos SET ${colunas.join(", ")} WHERE id = $1`,
    valores
  );
}

async function cancelarCobrancasPendentes(client, assinaturaId) {
  await client.query(
    `UPDATE pagamentos
     SET situacao = 'canceled', cancelado_em = now()
     WHERE assinatura_id = $1 AND situacao IN ('pending', 'overdue')`,
    [assinaturaId]
  );
}

async function criarRenovacao(client, pagamento, assinatura) {
  const inicio = new Date(pagamento.periodo_fim);
  const fim = adicionarPeriodo(inicio, assinatura.periodicidade);
  const simulada = assinatura.provedor === "simulator" ? gerarCobrancaSimulada() : null;

  const criado = await inserirPagamento(client, {
    clienteId: assinatura.cliente_id,
    assinaturaId: assinatura.id,
    valorCentavos: assinatura.preco_centavos,
    vencimento: dataISO(inicio),
    periodoInicio: inicio,
    periodoFim: fim,
    provedor: assinatura.provedor,
    idExterno: simulada?.idExterno ?? null,
    tokenCheckoutHash: simulada ? sha256(simulada.tokenCheckout) : null,
    tokenCheckoutExpiraEm: simulada?.tokenCheckoutExpiraEm ?? null,
  });

  return criado;
}

export async function aplicarEvento(client, evento) {
  const pagamento = await bloquearPagamento(client, evento);
  // O valor informado pelo provedor precisa bater com o valor persistido.
  validarValorDoEvento(evento, pagamento);
  const ocorridoEm = dataDoEvento(evento);
  const tipo = evento.tipo;

  let resultado = "sem_alteracao";

  if (tipo === "payment.pending") {
    return "aguardando_confirmacao";
  }

  if (tipo === "payment.confirmed") {
    if (pagamento.situacao === "confirmed") return "ja_confirmado";
    if (!["pending", "overdue", "failed"].includes(pagamento.situacao)) {
      throw new ErroNegocio(`transicao_invalida:${pagamento.situacao}`);
    }

    await atualizarPagamento(client, pagamento.id, "confirmed", {
      confirmado_em: ocorridoEm,
    });

    const assinatura = await bloquearAssinatura(client, pagamento.assinatura_id);
    if (assinatura) {
      if (["pending_checkout", "past_due", "active", "cancel_scheduled"].includes(assinatura.situacao)) {
        const novaSituacao =
          assinatura.situacao === "pending_checkout" ? "active" : assinatura.situacao;
        await client.query(
          `UPDATE assinaturas
           SET situacao = $2,
               periodo_inicio = $3,
               periodo_fim = $4,
               ativada_em = COALESCE(ativada_em, now())
           WHERE id = $1`,
          [assinatura.id, novaSituacao, pagamento.periodo_inicio, pagamento.periodo_fim]
        );

        if (!assinatura.cancelar_no_fim && novaSituacao !== "cancel_scheduled") {
          await criarRenovacao(client, pagamento, {
            ...assinatura,
            situacao: novaSituacao,
            provedor: pagamento.provedor,
          });
        }
        resultado = "pagamento_confirmado";
      } else {
        resultado = "pagamento_confirmado_assinatura_encerrada";
      }
    } else {
      resultado = "pagamento_confirmado_sem_assinatura";
    }

    await auditar(client, {
      atorPapel: "sistema",
      acao: "pagamento.confirmado",
      entidadeTipo: "pagamento",
      entidadeId: pagamento.id,
      metadados: { evento_id: evento.id, valor_centavos: pagamento.valor_centavos },
    });
    return resultado;
  }

  if (tipo === "payment.overdue") {
    if (pagamento.situacao !== "pending") return `ignorado:${pagamento.situacao}`;
    await atualizarPagamento(client, pagamento.id, "overdue");
    const assinatura = await bloquearAssinatura(client, pagamento.assinatura_id);
    if (assinatura?.situacao === "active") {
      await client.query("UPDATE assinaturas SET situacao = 'past_due' WHERE id = $1", [
        assinatura.id,
      ]);
    }
    await auditar(client, {
      atorPapel: "sistema",
      acao: "pagamento.vencido",
      entidadeTipo: "pagamento",
      entidadeId: pagamento.id,
      metadados: { evento_id: evento.id },
    });
    return "pagamento_vencido";
  }

  if (tipo === "payment.refused" || tipo === "payment.failed") {
    if (!["pending", "overdue"].includes(pagamento.situacao)) {
      return `ignorado:${pagamento.situacao}`;
    }
    await atualizarPagamento(client, pagamento.id, "failed");
    const assinatura = await bloquearAssinatura(client, pagamento.assinatura_id);
    if (assinatura?.situacao === "active") {
      await client.query("UPDATE assinaturas SET situacao = 'past_due' WHERE id = $1", [
        assinatura.id,
      ]);
    }
    await auditar(client, {
      atorPapel: "sistema",
      acao: "pagamento.recusado",
      entidadeTipo: "pagamento",
      entidadeId: pagamento.id,
      metadados: { evento_id: evento.id },
    });
    return "pagamento_recusado";
  }

  if (tipo === "payment.canceled") {
    if (!["pending", "overdue"].includes(pagamento.situacao)) {
      return `ignorado:${pagamento.situacao}`;
    }
    await atualizarPagamento(client, pagamento.id, "canceled", {
      cancelado_em: ocorridoEm,
    });
    const assinatura = await bloquearAssinatura(client, pagamento.assinatura_id);
    if (assinatura?.situacao === "pending_checkout") {
      await client.query(
        `UPDATE assinaturas
         SET situacao = 'canceled', cancelada_em = now(), encerrada_em = now()
         WHERE id = $1`,
        [assinatura.id]
      );
    }
    await auditar(client, {
      atorPapel: "sistema",
      acao: "pagamento.cancelado",
      entidadeTipo: "pagamento",
      entidadeId: pagamento.id,
      metadados: { evento_id: evento.id },
    });
    return "pagamento_cancelado";
  }

  if (tipo === "payment.refunded") {
    if (pagamento.situacao !== "confirmed") {
      return `ignorado:${pagamento.situacao}`;
    }
    await atualizarPagamento(client, pagamento.id, "refunded", {
      estornado_em: ocorridoEm,
    });
    const assinatura = await bloquearAssinatura(client, pagamento.assinatura_id);
    if (
      assinatura &&
      ["active", "past_due", "cancel_scheduled"].includes(assinatura.situacao)
    ) {
      await client.query(
        `UPDATE assinaturas
         SET situacao = 'canceled', cancelar_no_fim = true,
             cancelada_em = now(), encerrada_em = now()
         WHERE id = $1`,
        [assinatura.id]
      );
      await cancelarCobrancasPendentes(client, assinatura.id);
    }
    await auditar(client, {
      atorPapel: "sistema",
      acao: "pagamento.estornado",
      entidadeTipo: "pagamento",
      entidadeId: pagamento.id,
      metadados: { evento_id: evento.id },
    });
    return "pagamento_estornado";
  }

  logger.warn("Tipo de evento sem tratamento", { tipo, eventoId: evento.id });
  return "tipo_ignorado";
}
