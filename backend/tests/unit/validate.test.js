import test from "node:test";
import assert from "node:assert/strict";
import { AppError } from "../../src/shared/errors.js";
import {
  booleano,
  email,
  enumerado,
  inteiroPositivo,
  objeto,
  paginacao,
  senha,
  texto,
  uuid,
} from "../../src/shared/validate.js";

function erroDe(fn) {
  try {
    fn();
  } catch (erro) {
    return erro;
  }
  return null;
}

test("email normaliza caixa e rejeita formatos invalidos", () => {
  assert.equal(email("  Ana.Demo@CICLO.local "), "ana.demo@ciclo.local");
  for (const invalido of ["semarroba", "a@b", "@ciclo.local", "a b@c.local", ""]) {
    assert.ok(erroDe(() => email(invalido)) instanceof AppError, invalido);
  }
});

test("senha exige tamanho minimo de 12 e letras com numeros", () => {
  assert.equal(senha("SenhaForte123"), "SenhaForte123");
  assert.ok(erroDe(() => senha("curta1")));
  assert.ok(erroDe(() => senha("somenteletras")));
  assert.ok(erroDe(() => senha("123456789012")));
  assert.ok(erroDe(() => senha(123456789012)));
});

test("texto respeita limites e padrao", () => {
  assert.equal(texto("  ok  ", "campo", { min: 2, max: 10 }), "ok");
  assert.equal(texto("", "campo", { min: 2, max: 10, padrao: "x" }), "x");
  assert.ok(erroDe(() => texto("a", "campo", { min: 2, max: 10 })));
  assert.ok(erroDe(() => texto("a".repeat(11), "campo", { min: 2, max: 10 })));
  assert.ok(erroDe(() => texto(42, "campo")));
});

test("uuid so aceita UUID valido", () => {
  assert.equal(
    uuid("3f6f0f7e-3a2b-4c1d-8e9f-0123456789ab"),
    "3f6f0f7e-3a2b-4c1d-8e9f-0123456789ab"
  );
  for (const invalido of ["123", "", "3f6f0f7e-3a2b-4c1d-8e9f", null, 10]) {
    assert.ok(erroDe(() => uuid(invalido)), String(invalido));
  }
});

test("inteiroPositivo rejeita zero, negativos e floats", () => {
  assert.equal(inteiroPositivo("4900", "preco"), 4900);
  for (const invalido of [0, -1, 1.5, "abc", null, "1e3", "49.90", [4900], true]) {
    assert.ok(erroDe(() => inteiroPositivo(invalido, "preco")), String(invalido));
  }
});

test("paginacao usa padroes e valida limite/deslocamento", () => {
  assert.deepEqual(paginacao({}), { limite: 50, deslocamento: 0 });
  assert.deepEqual(paginacao({ limite: "100" }), { limite: 100, deslocamento: 0 });
  assert.deepEqual(paginacao({ limite: "1", deslocamento: "20" }), {
    limite: 1,
    deslocamento: 20,
  });
  assert.deepEqual(paginacao({ limite: "" }), { limite: 50, deslocamento: 0 });
});

test("paginacao recusa valores que antes viravam NaN no SQL", () => {
  const invalidos = [
    { limite: "abc" },
    { limite: "0" },
    { limite: "101" },
    { limite: "1.5" },
    { limite: "1e3" },
    { limite: "-1" },
    { limite: ["1", "2"] },
    { deslocamento: "-1" },
    { deslocamento: "abc" },
    { deslocamento: "1.5" },
    { deslocamento: ["0"] },
    { deslocamento: "99999999999999999999" },
  ];
  for (const query of invalidos) {
    assert.ok(erroDe(() => paginacao(query)), JSON.stringify(query));
  }
});

test("enumerado restringe aos valores permitidos", () => {
  assert.equal(enumerado("mensal", "periodicidade", ["mensal", "anual"]), "mensal");
  assert.ok(erroDe(() => enumerado("semanal", "periodicidade", ["mensal", "anual"])));
});

test("booleano nao aceita strings", () => {
  assert.equal(booleano(true, "ativo"), true);
  assert.equal(booleano(false, "ativo"), false);
  assert.ok(erroDe(() => booleano("true", "ativo")));
});

test("objeto rejeita arrays, null e primitivos", () => {
  assert.deepEqual(objeto({ a: 1 }), { a: 1 });
  for (const invalido of [null, [], "x", 1]) {
    assert.ok(erroDe(() => objeto(invalido)), String(invalido));
  }
});
