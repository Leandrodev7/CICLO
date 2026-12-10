import { comTransacao } from "../shared/db.js";
import { logger } from "../shared/logger.js";
import { auditar } from "../modules/audit/audit.js";
import { marcarVencidos } from "../modules/payments/service.js";
import { processarEventos, recuperarEventosTravados } from "../modules/webhooks/service.js";

export async function encerrarCiclos() {
  return comTransacao(async (client) => {
    const encerradas = await client.query(
      `UPDATE assinaturas
       SET situacao = 'canceled', encerrada_em = now()
       WHERE situacao = 'cancel_scheduled' AND periodo_fim <= now()
       RETURNING id, cliente_id`
    );
    for (const assinatura of encerradas.rows) {
      await auditar(client, {
        atorPapel: "sistema",
        acao: "assinatura.encerrada_no_fim_do_periodo",
        entidadeTipo: "assinatura",
        entidadeId: assinatura.id,
      });
    }

    const inadimplentes = await client.query(
      `UPDATE assinaturas a
       SET situacao = 'past_due'
       WHERE a.situacao = 'active'
         AND a.periodo_fim < now()
         AND NOT EXISTS (
           SELECT 1 FROM pagamentos p
           WHERE p.assinatura_id = a.id
             AND p.situacao IN ('pending', 'overdue')
             AND p.periodo_inicio >= a.periodo_fim
         )
       RETURNING id`
    );
    for (const assinatura of inadimplentes.rows) {
      await auditar(client, {
        atorPapel: "sistema",
        acao: "assinatura.inadimplente_por_vencimento",
        entidadeTipo: "assinatura",
        entidadeId: assinatura.id,
      });
    }

    const expiradas = await client.query(
      `UPDATE assinaturas
       SET situacao = 'expired', encerrada_em = now()
       WHERE (situacao = 'past_due' AND periodo_fim < now() - interval '7 days')
          OR (situacao = 'pending_checkout' AND criado_em < now() - interval '7 days')
       RETURNING id`
    );
    for (const assinatura of expiradas.rows) {
      await client.query(
        `UPDATE pagamentos SET situacao = 'canceled', cancelado_em = now()
         WHERE assinatura_id = $1 AND situacao IN ('pending', 'overdue')`,
        [assinatura.id]
      );
      await auditar(client, {
        atorPapel: "sistema",
        acao: "assinatura.expirada",
        entidadeTipo: "assinatura",
        entidadeId: assinatura.id,
      });
    }

    return {
      encerradas: encerradas.rowCount,
      inadimplentes: inadimplentes.rowCount,
      expiradas: expiradas.rowCount,
    };
  });
}

export async function executarCiclo() {
  const recuperados = await recuperarEventosTravados();
  const eventos = await processarEventos({ limite: 10 });
  const vencidos = await marcarVencidos();
  const ciclos = await encerrarCiclos();
  return { recuperados, eventos: eventos.length, vencidos, ...ciclos };
}

export async function iniciarWorker({ intervaloMs = 2000 } = {}) {
  let parando = false;
  const parar = () => {
    parando = true;
  };
  process.once("SIGINT", parar);
  process.once("SIGTERM", parar);

  while (!parando) {
    try {
      const resultado = await executarCiclo();
      if (
        resultado.recuperados ||
        resultado.eventos ||
        resultado.vencidos ||
        resultado.encerradas ||
        resultado.inadimplentes ||
        resultado.expiradas
      ) {
        logger.info("Ciclo executado", resultado);
      }
    } catch (erro) {
      logger.error("Falha no ciclo de jobs", { erro: erro.message });
    }
    await new Promise((resolve) => setTimeout(resolve, intervaloMs));
  }
  logger.info("Worker encerrado");
}
