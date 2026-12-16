import test from "node:test";
import assert from "node:assert/strict";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL = "postgresql://usuario:senha@127.0.0.1:55432/ciclo_test";
process.env.SESSION_SECRET = "s".repeat(32);
process.env.WEBHOOK_SECRET = "w".repeat(32);
process.env.PAYMENT_PROVIDER = "simulator";

const {
  LIMITES_MFA,
  chavesMfa,
  planejarTentativa,
  restanteBloqueio,
} = await import("../../src/shared/mfa-limit.js");

const BASE = Date.parse("2026-01-01T00:00:00Z");
const POR_USUARIO = {
  limite: LIMITES_MFA.porUsuario,
  janelaMs: LIMITES_MFA.janelaMs,
  bloqueioMs: LIMITES_MFA.bloqueioMs,
};
const POR_IP = { ...POR_USUARIO, limite: LIMITES_MFA.porIp };

function planejar(estado, agora, opcoes = POR_USUARIO) {
  return planejarTentativa(estado, agora, opcoes);
}

test("permite ate o limite e bloqueia a tentativa seguinte antes de verificar", () => {
  let estado = null;
  for (let i = 1; i <= LIMITES_MFA.porUsuario; i += 1) {
    const agora = BASE + i * 1000;
    estado = planejar(estado, agora);
    assert.equal(estado.permitido, true);
    assert.equal(estado.contador, i);
    assert.equal(estado.bloqueado_ate, null);
    assert.equal(estado.iniciouBloqueio, false);
    assert.equal(restanteBloqueio(estado, agora), 0);
  }

  const agora = BASE + 6000;
  const bloqueado = planejar(estado, agora);
  assert.equal(bloqueado.permitido, false);
  assert.equal(bloqueado.iniciouBloqueio, true);
  assert.equal(bloqueado.contador, LIMITES_MFA.porUsuario + 1);
  assert.equal(bloqueado.restante, LIMITES_MFA.bloqueioMs);
  assert.equal(restanteBloqueio(bloqueado, agora), LIMITES_MFA.bloqueioMs);
});

test("enquanto o bloqueio esta ativo nao incrementa nem reinicia o prazo", () => {
  let estado = null;
  for (let i = 1; i <= LIMITES_MFA.porUsuario + 1; i += 1) {
    estado = planejar(estado, BASE + i * 1000);
  }
  assert.equal(estado.permitido, false);
  assert.ok(estado.bloqueado_ate);

  const bloqueadoAte = new Date(estado.bloqueado_ate).getTime();
  const dentro = planejar(estado, bloqueadoAte - 5000);
  assert.equal(dentro.permitido, false);
  assert.equal(dentro.iniciouBloqueio, false);
  assert.equal(dentro.contador, estado.contador);
  assert.equal(
    new Date(dentro.bloqueado_ate).getTime(),
    bloqueadoAte,
    "o bloqueio nao deve ser estendido por novas tentativas"
  );
  assert.equal(dentro.restante, 5000);

  const expirado = planejar(estado, bloqueadoAte);
  assert.equal(expirado.permitido, true);
  assert.equal(expirado.bloqueado_ate, null);
});

test("janela expirada reinicia o contador e descarta bloqueio antigo", () => {
  let estado = null;
  for (let i = 1; i <= LIMITES_MFA.porUsuario + 1; i += 1) {
    estado = planejar(estado, BASE + i * 1000);
  }
  assert.equal(estado.permitido, false);

  const reinicio =
    BASE + LIMITES_MFA.janelaMs + LIMITES_MFA.bloqueioMs + 1;
  const novo = planejar(estado, reinicio);
  assert.equal(novo.permitido, true);
  assert.equal(novo.contador, 1);
  assert.equal(novo.bloqueado_ate, null);
  assert.equal(new Date(novo.janela_inicio).getTime(), reinicio);
});

test("limite por IP permite vinte reservas e bloqueia a vigesima primeira", () => {
  let estado = null;
  for (let i = 1; i <= LIMITES_MFA.porIp; i += 1) {
    estado = planejar(estado, BASE + i, POR_IP);
    assert.equal(estado.permitido, true, `reserva ${i} deveria ser permitida`);
  }

  const bloqueado = planejar(estado, BASE + LIMITES_MFA.porIp + 1, POR_IP);
  assert.equal(bloqueado.permitido, false);
  assert.equal(bloqueado.iniciouBloqueio, true);
  assert.equal(bloqueado.restante, LIMITES_MFA.bloqueioMs);
});

test("usuarios distintos nao compartilham a chave de usuario", () => {
  const a = chavesMfa("usuario-a", "203.0.113.10");
  const b = chavesMfa("usuario-b", "203.0.113.10");

  assert.notEqual(a.usuario, b.usuario);
  assert.equal(a.ip, b.ip);
});

test("estado de um usuario nao interfere no de outro", () => {
  let estadoA = null;
  for (let i = 1; i <= LIMITES_MFA.porUsuario + 1; i += 1) {
    estadoA = planejar(estadoA, BASE + i);
  }
  const estadoB = planejar(null, BASE);

  assert.equal(estadoA.permitido, false);
  assert.equal(estadoB.permitido, true);
  assert.equal(estadoB.contador, 1);
});

