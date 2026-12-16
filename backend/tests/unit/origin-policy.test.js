import test from "node:test";
import assert from "node:assert/strict";
import { origemDaAplicacaoPermitida } from "../../src/shared/origin.js";

test("aceita a origem configurada", () => {
  assert.equal(origemDaAplicacaoPermitida("http://127.0.0.1:3000", "http://127.0.0.1:3000"), true);
});

test("aceita alias localhost em desenvolvimento na mesma porta", () => {
  assert.equal(origemDaAplicacaoPermitida("http://localhost:3000", "http://127.0.0.1:3000"), true);
  assert.equal(origemDaAplicacaoPermitida("http://[::1]:3000", "http://localhost:3000"), true);
});

test("recusa hosts externos, portas diferentes e origem opaca", () => {
  assert.equal(origemDaAplicacaoPermitida("http://evil.example:3000", "http://127.0.0.1:3000"), false);
  assert.equal(origemDaAplicacaoPermitida("http://localhost:3001", "http://127.0.0.1:3000"), false);
  assert.equal(origemDaAplicacaoPermitida("null", "http://127.0.0.1:3000"), false);
});

test("em produção exige exatamente a origem configurada", () => {
  assert.equal(origemDaAplicacaoPermitida("http://localhost:3000", "http://127.0.0.1:3000", true), false);
  assert.equal(origemDaAplicacaoPermitida("https://ciclo.example", "https://ciclo.example", true), true);
});

test("aceita requisições sem o cabeçalho Origin", () => {
  assert.equal(origemDaAplicacaoPermitida(undefined, "http://127.0.0.1:3000"), true);
});