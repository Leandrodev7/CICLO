import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";

// O frontend usa modulos ES nativos (sem build). api.js nao acessa `document`
// nem `window` no topo, entao pode ser importado no Node para testar as
// funcoes puras de dinheiro.
const raiz = path.resolve(import.meta.dirname, "..", "..", "..");
const moduloApi = await import(
  pathToFileURL(path.join(raiz, "frontend", "assets", "js", "api.js")).href
);
const { paraCentavos, deCentavos, formatarMoeda } = moduloApi;

function centavos(entrada) {
  return paraCentavos(entrada);
}

test("paraCentavos converte decimal textual exato", () => {
  const casos = [
    ["49,90", 4990],
    ["49.90", 4990],
    ["49,9", 4990],
    ["49.9", 4990],
    ["49", 4900],
    ["0,01", 1],
    ["0", 0],
    ["00049.90", 4990],
    [" 49,90 ", 4990],
    ["12,34", 1234],
    [49.9, 4990],
    [49, 4900],
    [0.01, 1],
  ];
  for (const [entrada, esperado] of casos) {
    assert.equal(centavos(entrada), esperado, `entrada: ${String(entrada)}`);
  }
});

test("paraCentavos aceita separador de milhar inequivoco", () => {
  assert.equal(centavos("1.234,56"), 123456);
  assert.equal(centavos("1,234.56"), 123456);
  assert.equal(centavos("12.345.678,90"), 1234567890);
  assert.equal(centavos("1.234,5"), 123450);
});

test("paraCentavos recusa mais de duas casas decimais", () => {
  for (const entrada of ["49,900", "49.999", "0,001", "1,005", "49.999", 1.005, 49.999]) {
    assert.equal(centavos(entrada), Number.NaN, `deveria recusar: ${String(entrada)}`);
  }
});

test("paraCentavos recusa formatos ambiguos de milhar", () => {
  // "1.234" e "1,234" podem ser milhar ou tres casas decimais: ambiguo.
  for (const entrada of ["1.234", "1,234", "12.345", "12,345"]) {
    assert.equal(centavos(entrada), Number.NaN, `deveria recusar: ${String(entrada)}`);
  }
});

test("paraCentavos recusa negativos, invalidos e nao finitos", () => {
  const invalidos = [
    "-1",
    "-0,01",
    "+1",
    ",90",
    ".90",
    "49,",
    "1.2.3",
    "1,2,3",
    "1e3",
    "1E-7",
    "0x10",
    "1 0",
    "",
    " ",
    "abc",
    "R$ 49,90",
    "Infinity",
    "NaN",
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
    assert.equal(centavos(entrada), Number.NaN, `deveria recusar: ${String(entrada)}`);
  }
});

test("paraCentavos respeita o limite seguro de centavos", () => {
  assert.equal(centavos("90071992547409,91"), Number.MAX_SAFE_INTEGER);
  assert.equal(centavos("90071992547409,92"), Number.NaN);
  assert.equal(centavos("999999999999999999999"), Number.NaN);
});

test("deCentavos formata com virgula e duas casas", () => {
  assert.equal(deCentavos(4990), "49,90");
  assert.equal(deCentavos(10), "0,10");
  assert.equal(deCentavos(0), "0,00");
  assert.equal(deCentavos(123456), "1234,56");
  assert.equal(deCentavos(-1), "");
  assert.equal(deCentavos(1.5), "");
  assert.equal(deCentavos("100"), "1,00");
});

test("deCentavos e paraCentavos fazem ida e volta", () => {
  for (const valor of [0, 1, 10, 4990, 149000, 123456, 9007199254740991]) {
    assert.equal(paraCentavos(deCentavos(valor)), valor, `valor: ${valor}`);
  }
});

test("formatarMoeda nao exibe NaN nem valores invalidos", () => {
  assert.equal(formatarMoeda(undefined), "—");
  assert.equal(formatarMoeda(Number.NaN), "—");
  assert.equal(formatarMoeda(-10), "—");
  assert.equal(formatarMoeda(1.5), "—");
  assert.match(formatarMoeda(4990), /49,90/);
});
