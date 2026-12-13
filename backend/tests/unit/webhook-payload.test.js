import test from "node:test";
import assert from "node:assert/strict";

// `npm run test:unit` roda sem .env. O config exige segredos desde o import;
// definimos defaults apenas para permitir o carregamento (nenhuma conexao e
// aberta). Em `npm test` o .env.test ja fornece os valores reais.
process.env.SESSION_SECRET ??= "0".repeat(32);
process.env.WEBHOOK_SECRET ??= "1".repeat(32);

const {
  normalizarEvento: normalizarSimulador,
  selecionarPayload: payloadSimulador,
} = await import("../../src/integrations/payments/simulator/provider.js");
const {
  normalizarEvento: normalizarAsaas,
  selecionarPayload: payloadAsaas,
} = await import("../../src/integrations/payments/asaas/provider.js");

function json(payload) {
  return JSON.stringify(payload);
}

test("allowlist do simulador mantem apenas campos operacionais", () => {
  const corpo = {
    id: "evt_abc123",
    type: "payment.confirmed",
    external_id: "sim_123",
    occurred_at: "2026-12-12T00:00:00.000Z",
    valor_centavos: 4900,
    customer: {
      name: "Ana Demo",
      email: "ana@exemplo.local",
      document: "123.456.789-01",
    },
    card: {
      holder: "Ana Demo",
      number: "4111 1111 1111 1111",
      cvv: "123",
      expiry: "12/2030",
    },
    metadata: { segredo: "nao-persistir" },
    status: "CONFIRMED",
  };

  const payload = payloadSimulador(corpo);
  assert.deepEqual(payload, {
    id: "evt_abc123",
    type: "payment.confirmed",
    external_id: "sim_123",
    occurred_at: "2026-12-12T00:00:00.000Z",
    valor_centavos: 4900,
  });

  const bruto = json(payload);
  for (const proibido of [
    "4111",
    "cvv",
    "expiry",
    "123.456.789-01",
    "ana@exemplo.local",
    "nao-persistir",
    "CONFIRMED",
  ]) {
    assert.equal(bruto.includes(proibido), false, `payload vazou: ${proibido}`);
  }
});

test("allowlist do simulador nao quebra com campos ausentes", () => {
  assert.deepEqual(payloadSimulador({}), {
    id: null,
    type: null,
    external_id: null,
    occurred_at: null,
    valor_centavos: null,
  });
  assert.deepEqual(payloadSimulador(null), {
    id: null,
    type: null,
    external_id: null,
    occurred_at: null,
    valor_centavos: null,
  });
});

test("allowlist da Asaas mantem apenas id, evento e pagamento minimo", () => {
  const corpo = {
    id: "evt_asaas_1",
    event: "PAYMENT_RECEIVED",
    payment: {
      id: "pay_1",
      value: 49.9,
      status: "RECEIVED",
      customer: "cus_1",
      creditCard: {
        creditCardNumber: "4111111111111111",
        creditCardHolderName: "Ana Demo",
        creditCardCvv: "123",
      },
      invoiceUrl: "https://asaas.example/fatura",
      description: "CICLO - assinatura",
    },
    customer: {
      name: "Ana Demo",
      email: "ana@exemplo.local",
      cpfCnpj: "123.456.789-01",
    },
  };

  const payload = payloadAsaas(corpo);
  assert.deepEqual(payload, {
    id: "evt_asaas_1",
    event: "PAYMENT_RECEIVED",
    payment: { id: "pay_1", value: 49.9 },
  });

  const bruto = json(payload);
  for (const proibido of [
    "4111111111111111",
    "creditCardCvv",
    "123",
    "ana@exemplo.local",
    "123.456.789-01",
    "asaas.example",
    "assinatura",
  ]) {
    assert.equal(bruto.includes(proibido), false, `payload vazou: ${proibido}`);
  }
});

test("allowlist da Asaas nao quebra com campos ausentes", () => {
  assert.deepEqual(payloadAsaas({}), {
    id: null,
    event: null,
    payment: { id: null, value: null },
  });
  assert.deepEqual(payloadAsaas(null), {
    id: null,
    event: null,
    payment: { id: null, value: null },
  });
});

test("normalizacao continua lendo o corpo cru, nao o payload reduzido", () => {
  const simulador = normalizarSimulador({
    id: "evt_1",
    type: "payment.confirmed",
    external_id: "sim_1",
    occurred_at: "2026-12-12T00:00:00.000Z",
  });
  assert.equal(simulador.idEvento, "evt_1");
  assert.equal(simulador.tipo, "payment.confirmed");
  assert.equal(simulador.idExterno, "sim_1");

  const asaas = normalizarAsaas({
    id: "evt_asaas_1",
    event: "PAYMENT_CONFIRMED",
    payment: { id: "pay_1", value: 49.9 },
  });
  assert.equal(asaas.idEvento, "evt_asaas_1");
  assert.equal(asaas.tipo, "payment.confirmed");
  assert.equal(asaas.idExterno, "pay_1");
});
