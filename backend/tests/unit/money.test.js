import test from "node:test";
import assert from "node:assert/strict";
import { centavosDeDecimal, decimalDeCentavos } from "../../src/shared/money.js";
import { validarValorDoEvento } from "../../src/modules/payments/valores.js";

function codigoDoErro(fn) {
  try {
    fn();
  } catch (erro) {
    return erro.codigo ?? erro.name;
  }
  return null;
}

test("converte decimais textuais exatos para centavos", () => {
  const casos = [
    ["49.90", 4990],
    ["49.9", 4990],
    ["49,90", 4990],
    ["49,9", 4990],
    ["0.01", 1],
    ["0", 0],
    ["1490", 149000],
    [" 49.90 ", 4990],
    ["00049.90", 4990],
    [49.9, 4990],
    [49, 4900],
    [0.1, 10],
  ];
  for (const [entrada, esperado] of casos) {
    assert.equal(centavosDeDecimal(entrada), esperado, `entrada: ${String(entrada)}`);
  }
});

test("recusa valores com mais de duas casas decimais", () => {
  for (const entrada of ["49.900", "49.999", "0.001", "1,005", 1.005, 49.999]) {
    assert.throws(
      () => centavosDeDecimal(entrada),
      /Valor monetario invalido/,
      `deveria recusar: ${String(entrada)}`
    );
  }
});

test("recusa valores negativos, ambiguos e nao finitos", () => {
  const invalidos = [
    "-1",
    "-0.01",
    "+1",
    ".90",
    ",90",
    "49.",
    "1.234",
    "1,234",
    "1.234,56",
    "1,234.56",
    "1.2.3",
    "1e3",
    "1E-7",
    "0x10",
    "1 0",
    " ",
    "",
    "abc",
    "Infinity",
    "NaN",
    "1,2,3",
    null,
    undefined,
    true,
    {},
    [],
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
  ];
  for (const entrada of invalidos) {
    assert.throws(
      () => centavosDeDecimal(entrada),
      /Valor monetario invalido/,
      `deveria recusar: ${String(entrada)}`
    );
  }
});

test("recusa valores acima do limite seguro de centavos", () => {
  assert.throws(
    () => centavosDeDecimal("999999999999999999999"),
    /limite permitido/
  );
});

test("formata centavos inteiros como decimal de duas casas", () => {
  assert.equal(decimalDeCentavos(4990), "49.90");
  assert.equal(decimalDeCentavos(10), "0.10");
  assert.equal(decimalDeCentavos(0), "0.00");
  assert.equal(decimalDeCentavos(149000), "1490.00");
  for (const invalido of [-1, 1.5, Number.NaN, "100"]) {
    assert.throws(() => decimalDeCentavos(invalido), /centavos invalido/);
  }
});

test("evento do simulador exige centavos inteiros iguais ao valor gravado", () => {
  const pagamento = { valor_centavos: 4990 };

  assert.equal(
    codigoDoErro(() =>
      validarValorDoEvento({ provedor: "simulator", payload: {} }, pagamento)
    ),
    null
  );
  assert.equal(
    codigoDoErro(() =>
      validarValorDoEvento(
        { provedor: "simulator", payload: { valor_centavos: 4990 } },
        pagamento
      )
    ),
    null
  );

  assert.equal(
    codigoDoErro(() =>
      validarValorDoEvento(
        { provedor: "simulator", payload: { valor_centavos: 50 } },
        pagamento
      )
    ),
    "valor_divergente"
  );
  for (const invalido of [49.9, -1, 1.5, "4990", Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.equal(
      codigoDoErro(() =>
        validarValorDoEvento(
          { provedor: "simulator", payload: { valor_centavos: invalido } },
          pagamento
        )
      ),
      "valor_invalido",
      `deveria recusar: ${String(invalido)}`
    );
  }
});

test("evento externo valida payment.value contra o valor gravado", () => {
  const pagamento = { valor_centavos: 4990 };
  const evento = (value) => ({ provedor: "asaas", payload: { payment: { value } } });

  assert.equal(codigoDoErro(() => validarValorDoEvento(evento(49.9), pagamento)), null);
  assert.equal(codigoDoErro(() => validarValorDoEvento(evento("49.90"), pagamento)), null);
  assert.equal(codigoDoErro(() => validarValorDoEvento(evento("49,90"), pagamento)), null);

  assert.equal(
    codigoDoErro(() => validarValorDoEvento(evento(50), pagamento)),
    "valor_divergente"
  );
  for (const invalido of [49.999, "49.900", -1, "abc", Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.equal(
      codigoDoErro(() => validarValorDoEvento(evento(invalido), pagamento)),
      "valor_invalido",
      `deveria recusar: ${String(invalido)}`
    );
  }

  // Payload sem valor continua aceito (compatibilidade com eventos antigos).
  assert.equal(
    codigoDoErro(() =>
      validarValorDoEvento({ provedor: "asaas", payload: { payment: {} } }, pagamento)
    ),
    null
  );
});
