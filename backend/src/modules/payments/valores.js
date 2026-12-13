import { ErroNegocio } from "../../shared/errors.js";
import { centavosDeDecimal } from "../../shared/money.js";

// Extrai o valor monetario informado pelo provedor no payload do evento.
// - simulator: usa centavos inteiros (valor_centavos) e exige inteiro >= 0;
// - demais provedores: usa payment.value em decimal textual e valida duas
//   casas no maximo.
// Retorna null quando o payload nao traz valor (eventos antigos/simulados).
function valorInformadoNoEvento(evento) {
  if (evento.provedor === "simulator") {
    const bruto = evento.payload?.valor_centavos;
    if (bruto === undefined || bruto === null) return null;
    if (!Number.isSafeInteger(bruto) || bruto < 0) {
      throw new ErroNegocio("valor_invalido");
    }
    return bruto;
  }

  const bruto = evento.payload?.payment?.value;
  if (bruto === undefined || bruto === null) return null;
  try {
    return centavosDeDecimal(bruto, "payment.value");
  } catch {
    throw new ErroNegocio("valor_invalido");
  }
}

// Garante que o valor do evento coincide com o valor gravado no pagamento.
// Divergencia ou formato invalido interrompe o processamento como erro de
// negocio (nao reprocessavel automaticamente).
export function validarValorDoEvento(evento, pagamento) {
  const informado = valorInformadoNoEvento(evento);
  if (informado === null) return;

  if (!Number.isSafeInteger(pagamento?.valor_centavos)) {
    throw new ErroNegocio("valor_invalido");
  }
  if (informado !== pagamento.valor_centavos) {
    throw new ErroNegocio("valor_divergente");
  }
}
