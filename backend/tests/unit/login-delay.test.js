import test from "node:test";
import assert from "node:assert/strict";

// `npm run test:unit` roda sem .env. O config exige segredos desde o import;
// definimos defaults apenas para permitir o carregamento (nenhuma conexao e
// aberta). Em `npm test` o .env.test ja fornece os valores reais.
process.env.SESSION_SECRET ??= "0".repeat(32);
process.env.WEBHOOK_SECRET ??= "1".repeat(32);

const {
  aplicarAtrasoLogin,
  atrasoProgressivoLogin,
  chaveLoginGlobal,
} = await import("../../src/shared/ratelimit.js");

test("atrasoProgressivoLogin e zero ate o limiar e para entradas invalidas", () => {
  for (const contador of [0, 1, 5, 9, 10]) {
    assert.equal(atrasoProgressivoLogin(contador), 0, String(contador));
  }
  for (const invalido of [Number.NaN, undefined, null, "abc", Number.POSITIVE_INFINITY]) {
    assert.equal(atrasoProgressivoLogin(invalido), 0, String(invalido));
  }
});

test("atrasoProgressivoLogin cresce em passos lineares e respeita o teto", () => {
  // Padroes: limiar 10, passo 200ms, teto 2000ms.
  assert.equal(atrasoProgressivoLogin(11), 200);
  assert.equal(atrasoProgressivoLogin(12), 400);
  assert.equal(atrasoProgressivoLogin(13), 600);
  assert.equal(atrasoProgressivoLogin(19), 1800);
  assert.equal(atrasoProgressivoLogin(20), 2000);
  assert.equal(atrasoProgressivoLogin(21), 2000);
  assert.equal(atrasoProgressivoLogin(1000), 2000);
});

test("atrasoProgressivoLogin aceita parametros customizados", () => {
  const opcoes = { apartirDe: 3, passoMs: 100, maxMs: 250 };
  assert.equal(atrasoProgressivoLogin(3, opcoes), 0);
  assert.equal(atrasoProgressivoLogin(4, opcoes), 100);
  assert.equal(atrasoProgressivoLogin(5, opcoes), 200);
  assert.equal(atrasoProgressivoLogin(6, opcoes), 250);
  assert.equal(atrasoProgressivoLogin(50, opcoes), 250);
});

test("chaveLoginGlobal usa hash e nao expoe o e-mail", () => {
  const chave = chaveLoginGlobal("Ana.Demo@CICLO.local");
  assert.match(chave, /^login:global:[0-9a-f]{64}$/);
  // Normaliza a caixa antes do hash.
  assert.equal(chave, chaveLoginGlobal("ana.demo@ciclo.local"));
  assert.equal(chave.includes("ana.demo"), false);
  assert.equal(chave.includes("@"), false);
  // Contas diferentes geram chaves diferentes.
  assert.notEqual(chave, chaveLoginGlobal("outra@ciclo.local"));
});

test("aplicarAtrasoLogin espera o tempo pedido e ignora valores invalidos", async () => {
  const inicio = process.hrtime.bigint();
  const aplicado = await aplicarAtrasoLogin(40);
  const decorridoMs = Number(process.hrtime.bigint() - inicio) / 1e6;

  assert.equal(aplicado, 40);
  assert.ok(decorridoMs >= 30, `atraso curto demais: ${decorridoMs}ms`);

  assert.equal(await aplicarAtrasoLogin(0), 0);
  assert.equal(await aplicarAtrasoLogin(-10), 0);
  assert.equal(await aplicarAtrasoLogin(Number.NaN), 0);
});
