// Interface comum aos provedores de pagamento.
//
// Todo provedor deve expor:
//   nome: string
//   criarCobranca({ pagamento, cliente, assinatura }) -> Promise<{ idExterno, checkoutToken|null }>
//   validarWebhook({ corpoBruto, cabecalhos }) -> { valido, motivo }
//   normalizarEvento(corpo) -> { idEvento, tipo, idExterno, ocorridoEm }
//   estornar(pagamento) -> Promise<void>
//
// Tipos internos de evento:
//   payment.confirmed | payment.refused | payment.pending | payment.overdue |
//   payment.canceled | payment.refunded

export const TIPOS_EVENTO = Object.freeze([
  "payment.confirmed",
  "payment.refused",
  "payment.pending",
  "payment.overdue",
  "payment.canceled",
  "payment.refunded",
]);
