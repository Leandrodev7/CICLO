import test from "node:test";
import assert from "node:assert/strict";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL = "postgresql://usuario:senha@127.0.0.1:55432/ciclo_test";
process.env.SESSION_SECRET = "s".repeat(32);
process.env.WEBHOOK_SECRET = "w".repeat(32);
process.env.PAYMENT_PROVIDER = "simulator";

const { liberarTentativaMfa, reservarTentativaMfa } = await import(
  "../../src/shared/mfa-limit-store.js"
);
const { LIMITES_MFA, chavesMfa } = await import("../../src/shared/mfa-limit.js");

function criarCliente(estadoInicial = {}) {
  const tabela = new Map(
    Object.entries(estadoInicial).map(([chave, linha]) => [chave, { ...linha }])
  );
  const operacoes = [];

  return {
    tabela,
    operacoes,
    async query(sql, parametros = []) {
      if (sql.includes("INSERT INTO limites_tentativas")) {
        operacoes.push(`insert:${parametros[0]}`);
        if (!tabela.has(parametros[0])) {
          tabela.set(parametros[0], {
            contador: 0,
            janela_inicio: new Date(),
            bloqueado_ate: null,
          });
        }
        return { rowCount: 1 };
      }

      if (sql.includes("FROM limites_tentativas WHERE chave = $1 FOR UPDATE")) {
        operacoes.push(`lock:${parametros[0]}`);
        const linha = tabela.get(parametros[0]);
        return { rows: linha ? [{ ...linha }] : [] };
      }

      if (sql.includes("UPDATE limites_tentativas") && sql.includes("GREATEST")) {
        operacoes.push(`decrementar:${parametros[0]}`);
        const linha = tabela.get(parametros[0]);
        if (linha) linha.contador = Math.max(linha.contador - 1, 0);
        return { rowCount: linha ? 1 : 0 };
      }

      if (sql.includes("UPDATE limites_tentativas")) {
        operacoes.push(`persistir:${parametros[0]}`);
        const linha = tabela.get(parametros[0]);
        if (linha) {
          linha.contador = parametros[1];
          linha.janela_inicio = parametros[2];
          linha.bloqueado_ate = parametros[3];
        }
        return { rowCount: linha ? 1 : 0 };
      }

      if (sql.includes("DELETE FROM limites_tentativas")) {
        operacoes.push(`remover:${parametros[0]}`);
        tabela.delete(parametros[0]);
        return { rowCount: 1 };
      }

      throw new Error(`Consulta inesperada: ${sql}`);
    },
  };
}

const USUARIO = "usuario-1";
const IP = "203.0.113.10";

test("primeira reserva cria as chaves de usuario e IP com contador 1", async () => {
  const cliente = criarCliente();
  const chaves = chavesMfa(USUARIO, IP);

  const resultado = await reservarTentativaMfa(cliente, USUARIO, IP);

  assert.deepEqual(resultado, {
    permitido: true,
    bloqueioIniciado: false,
    restante: 0,
  });
  assert.equal(cliente.tabela.get(chaves.usuario).contador, 1);
  assert.equal(cliente.tabela.get(chaves.ip).contador, 1);
});

test("bloqueia a sexta reserva e persiste o bloqueio do usuario", async () => {
  const cliente = criarCliente();
  const chaves = chavesMfa(USUARIO, IP);

  for (let i = 1; i <= LIMITES_MFA.porUsuario; i += 1) {
    const resultado = await reservarTentativaMfa(cliente, USUARIO, IP);
    assert.equal(resultado.permitido, true);
  }

  const bloqueado = await reservarTentativaMfa(cliente, USUARIO, IP);
  assert.equal(bloqueado.permitido, false);
  assert.equal(bloqueado.bloqueioIniciado, true);
  assert.equal(bloqueado.restante, LIMITES_MFA.bloqueioMs);

  const usuario = cliente.tabela.get(chaves.usuario);
  assert.equal(usuario.contador, LIMITES_MFA.porUsuario + 1);
  assert.ok(usuario.bloqueado_ate);

  const repetido = await reservarTentativaMfa(cliente, USUARIO, IP);
  assert.equal(repetido.permitido, false);
  assert.equal(repetido.bloqueioIniciado, false);
  assert.equal(cliente.tabela.get(chaves.usuario).contador, LIMITES_MFA.porUsuario + 1);
});

test("bloqueio por IP impede a reserva sem consumir a tentativa do usuario", async () => {
  const cliente = criarCliente();

  for (let i = 1; i <= LIMITES_MFA.porIp; i += 1) {
    const resultado = await reservarTentativaMfa(cliente, `usuario-${i}`, IP);
    assert.equal(resultado.permitido, true);
  }

  const bloqueado = await reservarTentativaMfa(cliente, "usuario-novo", IP);
  assert.equal(bloqueado.permitido, false);
  assert.equal(bloqueado.bloqueioIniciado, true);

  const chaveUsuario = chavesMfa("usuario-novo", IP).usuario;
  assert.equal(cliente.tabela.get(chaveUsuario).contador, 0);
});

test("sucesso remove o contador do usuario e preserva falhas anteriores por IP", async () => {
  const chaves = chavesMfa(USUARIO, IP);
  const cliente = criarCliente({
    [chaves.ip]: {
      contador: 3,
      janela_inicio: new Date(),
      bloqueado_ate: null,
    },
  });

  await reservarTentativaMfa(cliente, USUARIO, IP);
  assert.equal(cliente.tabela.get(chaves.ip).contador, 4);

  await liberarTentativaMfa(cliente, USUARIO, IP);

  assert.equal(cliente.tabela.has(chaves.usuario), false);
  assert.equal(cliente.tabela.get(chaves.ip).contador, 3);
});

test("libera sem levar o contador de IP abaixo de zero", async () => {
  const chaves = chavesMfa(USUARIO, IP);
  const cliente = criarCliente({
    [chaves.ip]: {
      contador: 0,
      janela_inicio: new Date(),
      bloqueado_ate: null,
    },
  });

  await liberarTentativaMfa(cliente, USUARIO, IP);

  assert.equal(cliente.tabela.get(chaves.ip).contador, 0);
});

test("ordem de locks e sempre usuario antes do IP", async () => {
  const cliente = criarCliente();
  const chaves = chavesMfa(USUARIO, IP);

  await reservarTentativaMfa(cliente, USUARIO, IP);

  assert.deepEqual(cliente.operacoes, [
    `insert:${chaves.usuario}`,
    `lock:${chaves.usuario}`,
    `insert:${chaves.ip}`,
    `lock:${chaves.ip}`,
    `persistir:${chaves.usuario}`,
    `persistir:${chaves.ip}`,
  ]);
});

