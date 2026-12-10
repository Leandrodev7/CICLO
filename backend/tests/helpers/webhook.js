import { montarEvento, assinar } from "../../src/integrations/payments/simulator/provider.js";

export function eventoAssinado({ tipo, idExterno, ocorridoEm }) {
  const corpo = JSON.stringify(montarEvento({ tipo, idExterno, ocorridoEm }));
  return { corpo, assinatura: assinar(corpo) };
}

export async function enviarWebhook(http, evento, { assinatura } = {}) {
  return http.enviar("POST", "/api/webhooks/simulator", evento.corpo, {
    cabecalhos: {
      "content-type": "application/json",
      "x-ciclo-signature": assinatura ?? evento.assinatura,
    },
  });
}
