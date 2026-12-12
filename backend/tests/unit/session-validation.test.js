import test from "node:test";
import assert from "node:assert/strict";
import { sessaoValida } from "../../src/modules/authentication/session-validation.js";

const AGORA = new Date("2026-01-01T00:00:00Z");
const USUARIO = "usuario-1";

function sessao(alteracoes = {}) {
  return {
    id: "sessao-1",
    usuario_id: USUARIO,
    revogada_em: null,
    expira_em: new Date("2026-01-01T08:00:00Z"),
    ...alteracoes,
  };
}

test("valida a sessao ativa do proprio usuario", () => {
  assert.equal(sessaoValida(sessao(), USUARIO, AGORA), true);
});

test("rejeita sessao revogada", () => {
  assert.equal(
    sessaoValida(sessao({ revogada_em: new Date("2025-12-31T23:00:00Z") }), USUARIO, AGORA),
    false
  );
});

test("rejeita sessao expirada", () => {
  assert.equal(
    sessaoValida(sessao({ expira_em: new Date("2025-12-31T23:59:59Z") }), USUARIO, AGORA),
    false
  );
});

test("rejeita sessao pertencente a outro usuario", () => {
  assert.equal(sessaoValida(sessao({ usuario_id: "outro-usuario" }), USUARIO, AGORA), false);
});

test("rejeita sessao ausente ou sem identificador de usuario", () => {
  assert.equal(sessaoValida(null, USUARIO, AGORA), false);
  assert.equal(sessaoValida(undefined, USUARIO, AGORA), false);
  assert.equal(sessaoValida(sessao(), null, AGORA), false);
});
