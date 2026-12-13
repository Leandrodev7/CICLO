import { randomBytes } from "node:crypto";
import { config } from "../../../config/index.js";
import { hmacSha256 } from "../../../shared/security.js";

// Provedor local: nenhuma chamada externa, nenhuma credencial, nenhum cartao.
// Cada acao do usuario gera um evento assinado com o mesmo segredo dos webhooks,
// que passa pelo mesmo caminho de validacao e persistencia do provedor real.

export const nome = "simulator";

const MAPA_RESULTADO = Object.freeze({
  aprovado: "payment.confirmed",
  recusado: "payment.refused",
  pendente: "payment.pending",
  vencido: "payment.overdue",
  cancelado: "payment.canceled",
  estornado: "payment.refunded",
});

export async function criarCobranca() {
  return {
    idExterno: `sim_${randomBytes(10).toString("hex")}`,
    checkoutToken: randomBytes(24).toString("base64url"),
  };
}

export function validarWebhook({ corpoBruto, cabecalhos }) {
  const recebida = String(cabecalhos["x-ciclo-signature"] ?? "");
  const esperada = hmacSha256(config.webhookSecret, corpoBruto);
  if (!recebida || recebida.length !== esperada.length) {
    return { valido: false, motivo: "assinatura_ausente" };
  }
  // Comparacao em tempo constante simples: hashes hexadecimais tem tamanho fixo.
  let diferenca = 0;
  for (let i = 0; i < esperada.length; i += 1) {
    diferenca |= esperada.charCodeAt(i) ^ recebida.charCodeAt(i);
  }
  return diferenca === 0
    ? { valido: true }
    : { valido: false, motivo: "assinatura_invalida" };
}

export function normalizarEvento(corpo) {
  const tipo = MAPA_RESULTADO[corpo?.resultado] ?? corpo?.type;
  if (!corpo?.id || !tipo) {
    return { idEvento: null, tipo: null, idExterno: null, ocorridoEm: null };
  }
  return {
    idEvento: String(corpo.id),
    tipo,
    idExterno: corpo.external_id ? String(corpo.external_id) : null,
    ocorridoEm: corpo.occurred_at ? new Date(corpo.occurred_at) : new Date(),
  };
}

// Allowlist do payload persistido: apenas o necessario para processar e
// reprocessar o evento. Qualquer outro campo do corpo (dados de cartao,
// documento, e-mail, endereco) e descartado antes de ir para o banco.
export function selecionarPayload(corpo) {
  return {
    id: corpo?.id ?? null,
    type: corpo?.type ?? null,
    external_id: corpo?.external_id ?? null,
    occurred_at: corpo?.occurred_at ?? null,
    valor_centavos: corpo?.valor_centavos ?? null,
  };
}

export function montarEvento({ tipo, idExterno, valorCentavos, ocorridoEm = new Date() }) {
  const evento = {
    id: `evt_${randomBytes(12).toString("hex")}`,
    type: tipo,
    external_id: idExterno,
    occurred_at: ocorridoEm.toISOString(),
    provider: "simulator",
  };
  // O simulador carrega o valor em centavos inteiros, exercitando a mesma
  // validacao de consistencia aplicada aos provedores externos.
  if (valorCentavos !== undefined) {
    if (!Number.isSafeInteger(valorCentavos) || valorCentavos < 0) {
      throw new Error("valorCentavos do simulador deve ser inteiro nao negativo.");
    }
    evento.valor_centavos = valorCentavos;
  }
  return evento;
}

export function assinar(corpoBruto) {
  return hmacSha256(config.webhookSecret, corpoBruto);
}

export async function estornar() {
  // No simulador o estorno tambem e um evento; quem chama decide o tipo.
  return { ok: true };
}
