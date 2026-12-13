import { randomBytes } from "node:crypto";
import { config } from "../../config/index.js";
import { consultar, comTransacao } from "../../shared/db.js";
import { AppError, erroConflito, erroNaoEncontrado, erroRegra } from "../../shared/errors.js";
import { sha256 } from "../../shared/security.js";
import { obterProvedor } from "../../integrations/payments/index.js";
import * as simulador from "../../integrations/payments/simulator/provider.js";
import { auditar } from "../audit/audit.js";
import { obterClientePorUsuario } from "../customers/service.js";
import { receberEvento } from "../webhooks/service.js";

const RESULTADOS = Object.freeze({
  aprovado: "payment.confirmed",
  recusado: "payment.refused",
  pendente: "payment.pending",
  vencido: "payment.overdue",
  cancelado: "payment.canceled",
  estornado: "payment.refunded",
});

const COLUNAS_PAGAMENTO = `
  p.id, p.cliente_id, p.assinatura_id, p.valor_centavos, p.situacao, p.vencimento,
  p.periodo_inicio, p.periodo_fim, p.confirmado_em, p.cancelado_em, p.estornado_em,
  p.provedor, p.id_externo, p.criado_em, p.atualizado_em,
  a.plano_nome, a.periodicidade, a.situacao AS assinatura_situacao
`;

export async function listarPagamentosCliente(clienteId, { situacao, limite = 50, deslocamento = 0 }) {
  const filtros = ["p.cliente_id = $1"];
  const parametros = [clienteId];
  if (situacao) {
    parametros.push(situacao);
    filtros.push(`p.situacao = $${parametros.length}`);
  }
  parametros.push(Math.min(Math.max(limite, 1), 100), Math.max(deslocamento, 0));

  const { rows } = await consultar(
    `SELECT ${COLUNAS_PAGAMENTO}
     FROM pagamentos p JOIN assinaturas a ON a.id = p.assinatura_id
     WHERE ${filtros.join(" AND ")}
     ORDER BY p.criado_em DESC
     LIMIT $${parametros.length - 1} OFFSET $${parametros.length}`,
    parametros
  );
  return rows;
}

export async function listarPagamentosAdmin({ situacao, clienteId, limite = 50, deslocamento = 0 }) {
  const filtros = [];
  const parametros = [];
  if (situacao) {
    parametros.push(situacao);
    filtros.push(`p.situacao = $${parametros.length}`);
  }
  if (clienteId) {
    parametros.push(clienteId);
    filtros.push(`p.cliente_id = $${parametros.length}`);
  }
  parametros.push(Math.min(Math.max(limite, 1), 100), Math.max(deslocamento, 0));

  const { rows } = await consultar(
    `SELECT ${COLUNAS_PAGAMENTO}, c.nome_completo, u.email
     FROM pagamentos p
     JOIN assinaturas a ON a.id = p.assinatura_id
     JOIN clientes c ON c.id = p.cliente_id
     JOIN usuarios u ON u.id = c.usuario_id
     ${filtros.length ? `WHERE ${filtros.join(" AND ")}` : ""}
     ORDER BY p.criado_em DESC
     LIMIT $${parametros.length - 1} OFFSET $${parametros.length}`,
    parametros
  );
  return rows;
}

export async function obterPagamentoDoCliente(usuarioId, pagamentoId) {
  const cliente = await obterClientePorUsuario(usuarioId);
  const { rows } = await consultar(
    `SELECT ${COLUNAS_PAGAMENTO}
     FROM pagamentos p JOIN assinaturas a ON a.id = p.assinatura_id
     WHERE p.id = $1 AND p.cliente_id = $2`,
    [pagamentoId, cliente.id]
  );
  if (!rows[0]) throw erroNaoEncontrado("Pagamento nao encontrado.");
  return rows[0];
}

export async function gerarCheckoutDoCliente(usuarioId, pagamentoId) {
  if (!config.simuladorHabilitado) {
    throw erroRegra(
      "Checkout local disponivel apenas fora de producao com o simulador.",
      "simulador_desabilitado"
    );
  }

  const cliente = await obterClientePorUsuario(usuarioId);
  const { rows } = await consultar(
    `SELECT id, situacao, provedor FROM pagamentos
     WHERE id = $1 AND cliente_id = $2`,
    [pagamentoId, cliente.id]
  );
  const pagamento = rows[0];
  if (!pagamento) throw erroNaoEncontrado("Pagamento nao encontrado.");
  if (pagamento.provedor !== "simulator") {
    throw erroRegra("Pagamento nao pertence ao simulador.", "provedor_invalido");
  }
  if (!["pending", "overdue", "failed"].includes(pagamento.situacao)) {
    throw erroRegra(
      "Este pagamento nao esta aguardando pagamento.",
      "pagamento_fora_de_fluxo"
    );
  }

  const token = novoTokenSimulado();
  const expiraEm = new Date(Date.now() + config.limites.tokenCheckoutMs);
  await consultar(
    `UPDATE pagamentos
        SET token_checkout_hash = $2,
            token_checkout_expira_em = $3,
            token_checkout_usado_em = NULL
      WHERE id = $1`,
    [pagamento.id, sha256(token), expiraEm]
  );

  // O token vai embutido na URL e nao e devolvido em campo separado.
  return { url: `/checkout?token=${token}` };
}

export async function resumoCheckout(token) {
  const { rows } = await consultar(
    `SELECT p.id, p.valor_centavos, p.situacao, p.vencimento, p.provedor,
            p.token_checkout_usado_em, p.token_checkout_expira_em,
            a.plano_nome, a.periodicidade, c.nome_completo
     FROM pagamentos p
     JOIN assinaturas a ON a.id = p.assinatura_id
     JOIN clientes c ON c.id = p.cliente_id
     WHERE p.token_checkout_hash = $1
       AND p.token_checkout_expira_em > now()`,
    [sha256(token)]
  );
  if (!rows[0]) throw erroNaoEncontrado("Checkout nao encontrado ou expirado.");
  const pagamento = rows[0];
  return {
    pagamento: {
      id: pagamento.id,
      valor_centavos: pagamento.valor_centavos,
      situacao: pagamento.situacao,
      vencimento: pagamento.vencimento,
      plano_nome: pagamento.plano_nome,
      periodicidade: pagamento.periodicidade,
    },
    cliente: { nome: pagamento.nome_completo },
    // O resumo continua legivel apos o uso (para o frontend refletir o estado
    // final), mas o token nao permite nova acao.
    token_usado: Boolean(pagamento.token_checkout_usado_em),
    simulador: config.simuladorHabilitado && pagamento.provedor === "simulator",
  };
}

export async function simularPagamento(token, resultado, { ip } = {}) {
  if (!config.simuladorHabilitado) {
    throw new AppError(
      403,
      "simulador_desabilitado",
      "Simulador de pagamentos indisponivel neste ambiente."
    );
  }
  if (resultado === "falha_comunicacao") {
    // Reproduz falha de rede: nada e persistido, nada muda e o token nao e
    // consumido, permitindo nova tentativa.
    throw new AppError(
      502,
      "falha_comunicacao",
      "Falha de comunicacao simulada. O pagamento continua pendente; tente novamente."
    );
  }

  const tipo = RESULTADOS[resultado];
  if (!tipo) {
    throw new AppError(422, "resultado_invalido", "Resultado de simulacao desconhecido.");
  }

  // Consumo atomico: o SELECT ... FOR UPDATE serializa requisicoes
  // concorrentes. A segunda transacao enxerga token_checkout_usado_em
  // preenchido e e rejeitada, sem enfileirar um segundo evento.
  const consumo = await comTransacao(async (client) => {
    const { rows } = await client.query(
      `SELECT id, situacao, provedor, id_externo,
              token_checkout_usado_em, token_checkout_expira_em
         FROM pagamentos
        WHERE token_checkout_hash = $1
        FOR UPDATE`,
      [sha256(token)]
    );
    const pagamento = rows[0];
    if (!pagamento) return { erro: "indisponivel" };
    if (pagamento.token_checkout_usado_em) return { erro: "indisponivel" };
    if (
      !pagamento.token_checkout_expira_em ||
      new Date(pagamento.token_checkout_expira_em).getTime() <= Date.now()
    ) {
      return { erro: "indisponivel" };
    }
    if (pagamento.provedor !== "simulator") return { erro: "provedor" };

    if (!["pending", "overdue", "failed"].includes(pagamento.situacao)) {
      const permitido =
        tipo === "payment.refunded" && pagamento.situacao === "confirmed";
      if (!permitido) {
        return { erro: "fluxo", situacao: pagamento.situacao };
      }
    }

    // Uso unico: invalida o token antes de enfileirar o evento.
    await client.query(
      "UPDATE pagamentos SET token_checkout_usado_em = now() WHERE id = $1",
      [pagamento.id]
    );
    return { pagamento };
  });

  if (consumo.erro === "provedor") {
    throw erroRegra("Pagamento nao pertence ao simulador.", "provedor_invalido");
  }
  if (consumo.erro === "fluxo") {
    throw erroRegra(
      `Pagamento nao esta em situacao compativel com esta simulacao (situacao atual: ${consumo.situacao}).`,
      "pagamento_fora_de_fluxo"
    );
  }
  if (consumo.erro) {
    throw erroNaoEncontrado("Checkout nao encontrado, expirado ou ja utilizado.");
  }

  const pagamento = consumo.pagamento;
  const evento = simulador.montarEvento({
    tipo,
    idExterno: pagamento.id_externo,
    valorCentavos: pagamento.valor_centavos,
  });
  const corpoBruto = JSON.stringify(evento);
  const assinatura = simulador.assinar(corpoBruto);

  await receberEvento({
    provedor: "simulator",
    corpoBruto,
    cabecalhos: { "x-ciclo-signature": assinatura },
    ip,
  });

  return { ok: true, evento: tipo, situacao_atual: pagamento.situacao };
}

export async function estornarPagamento(pagamentoId, contexto) {
  const { rows } = await consultar(
    "SELECT * FROM pagamentos WHERE id = $1",
    [pagamentoId]
  );
  const pagamento = rows[0];
  if (!pagamento) throw erroNaoEncontrado("Pagamento nao encontrado.");
  if (pagamento.situacao !== "confirmed") {
    throw erroRegra("Somente pagamentos confirmados podem ser estornados.", "estorno_invalido");
  }
  if (!pagamento.id_externo) {
    throw erroRegra("Pagamento sem identificador no provedor.", "sem_id_externo");
  }

  if (pagamento.provedor === "simulator") {
    if (!config.simuladorHabilitado) {
      throw erroRegra("Simulador desabilitado neste ambiente.", "simulador_desabilitado");
    }
    const evento = simulador.montarEvento({
      tipo: "payment.refunded",
      idExterno: pagamento.id_externo,
      valorCentavos: pagamento.valor_centavos,
    });
    const corpoBruto = JSON.stringify(evento);
    await receberEvento({
      provedor: "simulator",
      corpoBruto,
      cabecalhos: { "x-ciclo-signature": simulador.assinar(corpoBruto) },
      ip: contexto.ip,
    });
  } else {
    await obterProvedor(pagamento.provedor).estornar(pagamento);
  }

  await comTransacao(async (client) => {
    await auditar(client, {
      atorUsuarioId: contexto.usuarioId,
      atorPapel: "admin",
      acao: "pagamento.estorno_solicitado",
      entidadeTipo: "pagamento",
      entidadeId: pagamento.id,
      metadados: { valor_centavos: pagamento.valor_centavos },
      ip: contexto.ip,
    });
  });

  return { ok: true, situacao: "em_processamento" };
}

export async function indicadores() {
  const { rows } = await consultar(
    `SELECT
       (SELECT count(*) FROM clientes WHERE situacao = 'ativo') AS clientes_ativos,
       (SELECT count(*) FROM assinaturas WHERE situacao IN ('active', 'cancel_scheduled')) AS assinaturas_ativas,
       (SELECT count(*) FROM assinaturas WHERE situacao = 'past_due') AS assinaturas_inadimplentes,
       (SELECT count(*) FROM pagamentos WHERE situacao IN ('pending', 'overdue')) AS pagamentos_em_aberto,
       (SELECT count(*) FROM eventos_provedor WHERE situacao = 'failed') AS eventos_com_falha,
       (SELECT COALESCE(sum(preco_centavos), 0) FROM assinaturas
          WHERE situacao IN ('active', 'cancel_scheduled') AND periodicidade = 'mensal') AS mrr_mensal,
       (SELECT COALESCE(sum(preco_centavos), 0) FROM assinaturas
          WHERE situacao IN ('active', 'cancel_scheduled') AND periodicidade = 'anual') AS arr_anual,
       (SELECT COALESCE(sum(valor_centavos), 0) FROM pagamentos
          WHERE situacao = 'confirmed'
            AND date_trunc('month', confirmado_em) = date_trunc('month', now())) AS receita_mes`
  );

  const linha = rows[0];
  const mrrCentavos =
    Number(linha.mrr_mensal) + Math.round(Number(linha.arr_anual) / 12);
  return {
    clientes_ativos: Number(linha.clientes_ativos),
    assinaturas_ativas: Number(linha.assinaturas_ativas),
    assinaturas_inadimplentes: Number(linha.assinaturas_inadimplentes),
    pagamentos_em_aberto: Number(linha.pagamentos_em_aberto),
    eventos_com_falha: Number(linha.eventos_com_falha),
    mrr_centavos: mrrCentavos,
    receita_mes_centavos: Number(linha.receita_mes),
  };
}

export async function marcarVencidos() {
  const resultado = await comTransacao(async (client) => {
    const { rows } = await client.query(
      `UPDATE pagamentos
       SET situacao = 'overdue'
       WHERE situacao = 'pending' AND vencimento < current_date
       RETURNING id, assinatura_id, cliente_id`
    );
    for (const pagamento of rows) {
      await client.query(
        `UPDATE assinaturas SET situacao = 'past_due'
         WHERE id = $1 AND situacao = 'active'`,
        [pagamento.assinatura_id]
      );
      await auditar(client, {
        atorPapel: "sistema",
        acao: "pagamento.vencido_por_rotina",
        entidadeTipo: "pagamento",
        entidadeId: pagamento.id,
        metadados: {},
      });
    }
    return rows.length;
  });
  return resultado;
}

export function novoTokenSimulado() {
  return randomBytes(12).toString("hex");
}
