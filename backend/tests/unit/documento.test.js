import test from "node:test";
import assert from "node:assert/strict";
import {
  formatarDocumento,
  mascararDocumento,
  somenteDigitos,
  tipoDocumento,
} from "../../src/shared/documento.js";

test("somenteDigitos remove qualquer separador e aceita nulos", () => {
  assert.equal(somenteDigitos("123.456.789-01"), "12345678901");
  assert.equal(somenteDigitos("12.345.678/0001-95"), "12345678000195");
  assert.equal(somenteDigitos(" 123 456 789 01 "), "12345678901");
  assert.equal(somenteDigitos(null), "");
  assert.equal(somenteDigitos(undefined), "");
});

test("tipoDocumento decide apenas pelo tamanho", () => {
  assert.equal(tipoDocumento("123.456.789-01"), "cpf");
  assert.equal(tipoDocumento("12345678901"), "cpf");
  assert.equal(tipoDocumento("12.345.678/0001-95"), "cnpj");
  assert.equal(tipoDocumento("12345678000195"), "cnpj");

  for (const invalido of ["", "1234567890", "123456789012", "1234567890123", "123456789012345"]) {
    assert.equal(tipoDocumento(invalido), null, invalido);
  }
  assert.equal(tipoDocumento(null), null);
});

test("formatarDocumento aplica a mascara do tipo certo", () => {
  assert.equal(formatarDocumento("12345678901"), "123.456.789-01");
  assert.equal(formatarDocumento("123.456.789-01"), "123.456.789-01");
  assert.equal(formatarDocumento("12345678000195"), "12.345.678/0001-95");
  assert.equal(formatarDocumento("12.345.678/0001-95"), "12.345.678/0001-95");

  // Nunca inventa formato para tamanho desconhecido.
  for (const invalido of ["", "123", "1234567890", "1234567800019", "123456780001950"]) {
    assert.equal(formatarDocumento(invalido), null, invalido);
  }
  assert.equal(formatarDocumento(null), null);
});

test("mascararDocumento usa a mascara de CPF para 11 digitos", () => {
  assert.equal(mascararDocumento("12345678901"), "***.***.***-01");
  assert.equal(mascararDocumento("123.456.789-01"), "***.***.***-01");
  assert.equal(mascararDocumento("00000000000"), "***.***.***-00");
});

test("mascararDocumento usa a mascara de CNPJ para 14 digitos", () => {
  assert.equal(mascararDocumento("12345678000195"), "**.***.***/****-95");
  assert.equal(mascararDocumento("12.345.678/0001-95"), "**.***.***/****-95");
});

test("mascararDocumento nunca devolve o documento completo", () => {
  const documentos = [
    "123.456.789-01",
    "12345678901",
    "12.345.678/0001-95",
    "12345678000195",
  ];
  for (const documento of documentos) {
    const mascarado = mascararDocumento(documento);
    assert.ok(mascarado);
    const digitosOriginais = somenteDigitos(documento);
    // A mascara revela somente os dois ultimos digitos.
    assert.equal(somenteDigitos(mascarado).length, 2, documento);
    assert.equal(
      somenteDigitos(mascarado),
      digitosOriginais.slice(-2),
      documento
    );
    assert.notEqual(mascarado, documento);
  }
});

test("mascararDocumento devolve null para tamanho invalido", () => {
  for (const invalido of ["", "123", "1234567890", "123456789012", "123456789012345"]) {
    assert.equal(mascararDocumento(invalido), null, invalido);
  }
  assert.equal(mascararDocumento(null), null);
  assert.equal(mascararDocumento(undefined), null);
});

test("CPF e CNPJ nao trocam de mascara entre si", () => {
  const cpf = mascararDocumento("11122233344");
  const cnpj = mascararDocumento("11222333000144");
  assert.equal(cpf, "***.***.***-44");
  assert.equal(cnpj, "**.***.***/****-44");
  assert.notEqual(cpf, cnpj);
});
