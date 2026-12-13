import { config } from "../../../config/index.js";
import { compararSeguro } from "../../../shared/security.js";
import { logger } from "../../../shared/logger.js";

// Adaptador Asaas preparado para Sandbox. Opcional: sem credenciais ele fica inerte
// e o simulador local continua sendo o provedor padrao.

export const nome = "asaas";

const MAPA_EVENTOS = Object.freeze({
  PAYMENT_RECEIVED: "payment.confirmed",
  PAYMENT_CONFIRMED: "payment.confirmed",
  PAYMENT_OVERDUE: "payment.overdue",
  PAYMENT_DELETED: "payment.canceled",
  PAYMENT_REFUNDED: "payment.refunded",
  PAYMENT_PENDING: "payment.pending",
  PAYMENT_REFUSED: "payment.refused",
});

function configurado() {
  return Boolean(config.asaas.apiKey && !config.asaas.apiKey.includes("troque"));
}

async function chamar(caminho, opcoes = {}) {
  if (!configurado()) {
    throw new Error("Asaas nao configurado. Use PAYMENT_PROVIDER=simulator no ambiente local.");
  }
  const resposta = await fetch(`${config.asaas.baseUrl}${caminho}`, {
    ...opcoes,
    headers: {
      "content-type": "application/json",
      access_token: config.asaas.apiKey,
      ...(opcoes.headers ?? {}),
    },
    signal: AbortSignal.timeout(15_000),
  });
  if (!resposta.ok) {
    const texto = await resposta.text();
    logger.warn("Falha na API Asaas", { status: resposta.status, caminho });
    throw new Error(`Asaas retornou ${resposta.status}: ${texto.slice(0, 200)}`);
  }
  return resposta.json();
}

export async function criarCobranca({ pagamento, cliente }) {
  if (!configurado()) {
    throw new Error("Asaas nao configurado.");
  }
  const corpo = await chamar("/payments", {
    method: "POST",
    body: JSON.stringify({
      customer: cliente.asaas_id ?? undefined,
      billingType: "UNDEFINED",
      value: pagamento.valor_centavos / 100,
      dueDate: pagamento.vencimento,
      externalReference: pagamento.id,
      description: `CICLO - ${pagamento.descricao ?? "assinatura"}`,
    }),
  });
  return { idExterno: String(corpo.id), checkoutToken: null };
}

export function validarWebhook({ cabecalhos }) {
  const token = String(cabecalhos["asaas-access-token"] ?? "");
  if (!config.asaas.webhookToken) {
    return { valido: false, motivo: "webhook_token_nao_configurado" };
  }
  return compararSeguro(token, config.asaas.webhookToken)
    ? { valido: true }
    : { valido: false, motivo: "token_invalido" };
}

export function normalizarEvento(corpo) {
  const tipo = MAPA_EVENTOS[corpo?.event] ?? null;
  if (!corpo?.id || !tipo) {
    return { idEvento: null, tipo: null, idExterno: null, ocorridoEm: null };
  }
  return {
    idEvento: String(corpo.id),
    tipo,
    idExterno: corpo.payment?.id ? String(corpo.payment.id) : null,
    ocorridoEm: new Date(),
  };
}

// Allowlist do payload persistido. A Asaas envia dezenas de campos, incluindo
// dados do cliente e do meio de pagamento; guardamos apenas identificador,
// tipo, referencia do pagamento e valor (necessarios para aplicar e auditar o
// evento).
export function selecionarPayload(corpo) {
  return {
    id: corpo?.id ?? null,
    event: corpo?.event ?? null,
    payment: {
      id: corpo?.payment?.id ?? null,
      value: corpo?.payment?.value ?? null,
    },
  };
}

export async function estornar(pagamento) {
  const corpo = await chamar(`/payments/${encodeURIComponent(pagamento.id_externo)}/refund`, {
    method: "POST",
  });
  return { ok: Boolean(corpo), idExterno: pagamento.id_externo };
}
