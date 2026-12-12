import test from "node:test";
import assert from "node:assert/strict";
import { ativarSessaoMfa, bloquearSessaoAtual, marcarSessaoMfa } from "../../src/modules/authentication/mfa-session.js";

const USUARIO = "usuario-1";
const EXPIRA_ATIVA = new Date("2099-01-01T00:00:00Z");

function sessao(alteracoes = {}) {
  return {
    id: "sessao-1",
    usuario_id: USUARIO,
    revogada_em: null,
    expira_em: EXPIRA_ATIVA,
    ...alteracoes,
  };
}

function criarCliente(sessoes) {
  const atualizacoes = [];

  return {
    atualizacoes,
    async query(sql, parametros) {
      if (sql.includes("SELECT id, usuario_id, revogada_em, expira_em")) {
        return { rows: sessoes.filter((item) => item.id === parametros[0]) };
      }
      if (sql.includes("UPDATE sessoes SET mfa_verificado")) {
        const alvo = sessoes.find(
          (item) =>
            item.id === parametros[0] &&
            item.usuario_id === parametros[1] &&
            !item.revogada_em
        );
        if (alvo) atualizacoes.push(alvo.id);
        return { rowCount: alvo ? 1 : 0 };
      }
      throw new Error(`Consulta inesperada: ${sql}`);
    },
  };
}

test("ativa apenas a sessao atual e mantem as demais pendentes", async () => {
  const atual = sessao();
  const outra = sessao({ id: "sessao-2" });
  const cliente = criarCliente([atual, outra]);

  const resultado = await ativarSessaoMfa(cliente, {
    usuarioId: USUARIO,
    sessaoId: atual.id,
  });

  assert.equal(resultado.ok, true);
  assert.deepEqual(cliente.atualizacoes, [atual.id]);
  assert.equal(cliente.atualizacoes.includes(outra.id), false);
});

test("rejeita sessao revogada sem atualizar nada", async () => {
  const cliente = criarCliente([
    sessao({ revogada_em: new Date("2025-01-01T00:00:00Z") }),
  ]);

  const resultado = await ativarSessaoMfa(cliente, {
    usuarioId: USUARIO,
    sessaoId: "sessao-1",
  });

  assert.equal(resultado.ok, false);
  assert.deepEqual(cliente.atualizacoes, []);
});

test("rejeita sessao pertencente a outro usuario", async () => {
  const cliente = criarCliente([sessao({ usuario_id: "outro-usuario" })]);

  const resultado = await ativarSessaoMfa(cliente, {
    usuarioId: USUARIO,
    sessaoId: "sessao-1",
  });

  assert.equal(resultado.ok, false);
  assert.deepEqual(cliente.atualizacoes, []);
});

test("rejeita sessao expirada", async () => {
  const cliente = criarCliente([
    sessao({ expira_em: new Date("2000-01-01T00:00:00Z") }),
  ]);

  const resultado = await ativarSessaoMfa(cliente, {
    usuarioId: USUARIO,
    sessaoId: "sessao-1",
  });

  assert.equal(resultado.ok, false);
  assert.deepEqual(cliente.atualizacoes, []);
});

test("rejeita sessao inexistente", async () => {
  const cliente = criarCliente([]);

  const resultado = await ativarSessaoMfa(cliente, {
    usuarioId: USUARIO,
    sessaoId: "sessao-inexistente",
  });

  assert.equal(resultado.ok, false);
  assert.deepEqual(cliente.atualizacoes, []);
});

test("bloqueia e devolve a sessao valida para uso na mesma transacao", async () => {
  const atual = sessao();
  const cliente = criarCliente([atual, sessao({ id: "sessao-2" })]);

  const resultado = await bloquearSessaoAtual(cliente, {
    usuarioId: USUARIO,
    sessaoId: atual.id,
  });

  assert.equal(resultado.ok, true);
  assert.equal(resultado.sessao.id, atual.id);
  assert.deepEqual(cliente.atualizacoes, []);
});

test("marca apenas a sessao atual depois do bloqueio", async () => {
  const cliente = criarCliente([sessao(), sessao({ id: "sessao-2" })]);

  const resultado = await marcarSessaoMfa(cliente, {
    usuarioId: USUARIO,
    sessaoId: "sessao-1",
  });

  assert.equal(resultado.ok, true);
  assert.deepEqual(cliente.atualizacoes, ["sessao-1"]);
});
