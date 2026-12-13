import { config } from "../../config/index.js";
import { consultar, comTransacao } from "../../shared/db.js";
import { AppError, ErroNegocio } from "../../shared/errors.js";
import { logger } from "../../shared/logger.js";
import { obterProvedor } from "../../integrations/payments/index.js";
import { aplicarEvento } from "../payments/events.js";
import { auditar } from "../audit/audit.js";

const TIPOS_VALIDOS = new Set([
  "payment.confirmed",
  "payment.refused",
  "payment.pending",
  "payment.overdue",
  "payment.canceled",
  "payment.refunded",
]);

export async function receberEvento({ provedor, corpoBruto, cabecalhos, ip }) {
  // Defesa em profundidade: eventos do simulador nunca podem alterar
  // assinaturas fora dos ambientes em que o simulador esta habilitado.
  if (provedor === "simulator" && !config.simuladorHabilitado) {
    throw new AppError(404, "simulador_desabilitado", "Provedor indisponivel.");
  }
  if (!corpoBruto || corpoBruto.length === 0) {
    throw new AppError(400, "corpo_ausente", "Corpo do evento ausente.");
  }
  if (corpoBruto.length > 200_000) {
    throw new AppError(413, "corpo_grande", "Evento excede o limite permitido.");
  }

  const integracao = obterProvedor(provedor);
  const validacao = integracao.validarWebhook({ corpoBruto, cabecalhos });
  if (!validacao.valido) {
    throw new AppError(401, "assinatura_invalida", "Assinatura do evento invalida.");
  }

  let corpo;
  try {
    corpo = JSON.parse(corpoBruto.toString("utf8"));
  } catch {
    throw new AppError(400, "json_invalido", "Evento nao e um JSON valido.");
  }

  const normalizado = integracao.normalizarEvento(corpo);
  if (!normalizado.idEvento || !TIPOS_VALIDOS.has(normalizado.tipo)) {
    throw new AppError(422, "evento_invalido", "Evento sem identificador ou tipo reconhecido.");
  }

  // Allowlist: o corpo cru serve para validar HMAC e normalizar, mas o que vai
  // para o banco e apenas o conjunto minimo de campos. Se o provedor nao
  // declarar a allowlist, falha fechado (payload vazio) em vez de gravar tudo.
  const payload = typeof integracao.selecionarPayload === "function"
    ? integracao.selecionarPayload(corpo)
    : {};

  const { rows } = await consultar(
    `INSERT INTO eventos_provedor
       (provedor, id_evento_externo, tipo, payload, assinatura_valida, situacao, proxima_tentativa_em)
     VALUES ($1, $2, $3, $4::jsonb, true, 'pending', now())
     ON CONFLICT (provedor, id_evento_externo) DO NOTHING
     RETURNING id, recebido_em`,
    [provedor, normalizado.idEvento, normalizado.tipo, JSON.stringify(payload)]
  );

  if (rows.length === 0) {
    logger.info("Evento duplicado ignorado", {
      provedor,
      idEvento: normalizado.idEvento,
    });
    return { duplicado: true, eventoId: null };
  }

  logger.info("Evento persistido", {
    provedor,
    idEvento: normalizado.idEvento,
    tipo: normalizado.tipo,
    eventoId: rows[0].id,
    ip,
  });

  return { duplicado: false, eventoId: rows[0].id };
}

export async function processarEventos({ limite = 5 } = {}) {
  const { rows: reservados } = await consultar(
    `WITH alvo AS (
       SELECT id FROM eventos_provedor
       WHERE situacao IN ('pending', 'failed') AND proxima_tentativa_em <= now()
       ORDER BY recebido_em ASC
       LIMIT $1
       FOR UPDATE SKIP LOCKED
     )
     UPDATE eventos_provedor e
     SET situacao = 'processing', processando_desde = now(), tentativas = e.tentativas + 1
     FROM alvo
     WHERE e.id = alvo.id
     RETURNING e.*`,
    [limite]
  );

  const resultados = [];
  for (const evento of reservados) {
    try {
      const resultado = await comTransacao(async (client) => {
        const efeito = await aplicarEvento(client, evento);
        await client.query(
          `UPDATE eventos_provedor
           SET situacao = 'processed', resultado = $2, processado_em = now(), ultimo_erro = NULL
           WHERE id = $1`,
          [evento.id, efeito.slice(0, 500)]
        );
        return efeito;
      });
      resultados.push({ id: evento.id, situacao: "processed", resultado });
    } catch (erro) {
      const negocio = erro instanceof ErroNegocio;
      const tentativas = evento.tentativas;
      const esgotado = !negocio && tentativas >= config.limites.eventoMaxTentativas;
      const atrasoSegundos = Math.min(2 ** Math.min(tentativas, 8), 300);

      await consultar(
        `UPDATE eventos_provedor
         SET situacao = $2,
             ultimo_erro = $3,
             resultado = $4,
             proxima_tentativa_em = now() + ($5 || ' seconds')::interval
         WHERE id = $1`,
        [
          evento.id,
          negocio ? "ignored" : "failed",
          String(erro.message).slice(0, 500),
          negocio ? erro.codigo : esgotado ? "tentativas_esgotadas" : "erro_transitorio",
          negocio ? 0 : esgotado ? 86_400 : atrasoSegundos,
        ]
      );

      logger.warn("Evento nao processado", {
        eventoId: evento.id,
        tipo: evento.tipo,
        negocio,
        erro: erro.message,
        tentativas,
      });
      resultados.push({ id: evento.id, situacao: negocio ? "ignored" : "failed", erro: erro.message });
    }
  }

  return resultados;
}

export async function recuperarEventosTravados() {
  const { rowCount } = await consultar(
    `UPDATE eventos_provedor
     SET situacao = 'pending', processando_desde = NULL
     WHERE situacao = 'processing'
       AND processando_desde < now() - interval '5 minutes'`
  );
  return rowCount;
}

export async function listarEventos({ situacao, limite = 50, deslocamento = 0 }) {
  const filtros = [];
  const parametros = [];
  if (situacao) {
    parametros.push(situacao);
    filtros.push(`situacao = $${parametros.length}`);
  }
  parametros.push(Math.min(Math.max(limite, 1), 100), Math.max(deslocamento, 0));

  const { rows } = await consultar(
    `SELECT id, provedor, id_evento_externo, tipo, situacao, tentativas, resultado,
            ultimo_erro, recebido_em, processado_em, proxima_tentativa_em
     FROM eventos_provedor
     ${filtros.length ? `WHERE ${filtros.join(" AND ")}` : ""}
     ORDER BY recebido_em DESC
     LIMIT $${parametros.length - 1} OFFSET $${parametros.length}`,
    parametros
  );
  return rows;
}

export async function reprocessarEvento(id, contexto) {
  const { rows } = await consultar(
    `UPDATE eventos_provedor
     SET situacao = 'pending', proxima_tentativa_em = now(), processando_desde = NULL,
         ultimo_erro = NULL
     WHERE id = $1 AND situacao IN ('failed', 'ignored', 'processed')
     RETURNING id, situacao`,
    [id]
  );
  if (!rows[0]) {
    throw new AppError(409, "evento_nao_reprocessavel", "Evento nao pode ser reprocessado agora.");
  }
  await comTransacao(async (client) => {
    await auditar(client, {
      atorUsuarioId: contexto.usuarioId,
      atorPapel: "admin",
      acao: "evento.reprocessado",
      entidadeTipo: "evento_provedor",
      entidadeId: id,
      ip: contexto.ip,
    });
  });
  return rows[0];
}
