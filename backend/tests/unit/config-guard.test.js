import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { fileURLToPath } from "node:url";

const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

// O guard le as variaveis no import do modulo; estes valores simulam o modo
// de teste sem depender do .env.test local.
process.env.NODE_ENV = "test";
process.env.SESSION_SECRET = "s".repeat(32);
process.env.WEBHOOK_SECRET = "w".repeat(32);
process.env.DATABASE_URL = "postgresql://usuario:senha@127.0.0.1:55432/ciclo_test";

const { validarBancoDeTeste, config } = await import("../../src/config/index.js");

function urlDeTeste(sufixo = "") {
  return `postgresql://usuario:senha@127.0.0.1:55432/ciclo_test${sufixo}`;
}

test("aceita exatamente o host, porta e banco dedicados", () => {
  assert.deepEqual(validarBancoDeTeste(urlDeTeste()), {
    host: "127.0.0.1",
    porta: "55432",
    banco: "ciclo_test",
  });
});

const alvosProibidos = [
  ["porta 5432", "postgresql://usuario:senha@127.0.0.1:5432/ciclo_test"],
  ["banco ciclo (dev)", "postgresql://usuario:senha@127.0.0.1:55432/ciclo"],
  ["banco postgres", "postgresql://usuario:senha@127.0.0.1:55432/postgres"],
  ["host remoto", "postgresql://usuario:senha@remoto:55432/ciclo_test"],
  ["localhost", "postgresql://usuario:senha@localhost:55432/ciclo_test"],
  ["IPv6", "postgresql://usuario:senha@[::1]:55432/ciclo_test"],
  ["sem porta explicita", "postgresql://usuario:senha@127.0.0.1/ciclo_test"],
  ["porta alternativa", "postgresql://usuario:senha@127.0.0.1:6000/ciclo_test"],
];

for (const [nome, alvo] of alvosProibidos) {
  test(`rejeita ${nome}`, () => {
    assert.throws(() => validarBancoDeTeste(alvo), /Operacao bloqueada/);
  });
}

const queriesProibidas = [
  ["port=5432", "?port=5432"],
  ["host=remoto", "?host=remoto"],
  ["db=ciclo", "?db=ciclo"],
  ["sslmode=require", "?sslmode=require"],
  ["parametro qualquer", "?qualquer=1"],
];

for (const [nome, query] of queriesProibidas) {
  test(`rejeita query string ${nome}`, () => {
    assert.throws(
      () => validarBancoDeTeste(urlDeTeste(query)),
      /parametros de query/
    );
  });
}

test("rejeita URL invalida", () => {
  assert.throws(() => validarBancoDeTeste("nao-e-uma-url"), /Operacao bloqueada/);
});

test("rejeita protocolo nao PostgreSQL", () => {
  assert.throws(
    () => validarBancoDeTeste("mysql://usuario:senha@127.0.0.1:55432/ciclo_test"),
    /PostgreSQL/
  );
});

test("exige NODE_ENV=test antes de validar o banco", () => {
  const modulo = pathToFileURL(path.join(backendDir, "src", "config", "index.js")).href;
  const script = `import(${JSON.stringify(modulo)}).then((m) => {
    try { m.validarBancoDeTeste(); process.exit(9); }
    catch (erro) { console.error(erro.message); process.exit(1); }
  });`;

  const resultado = spawnSync(process.execPath, ["--input-type=module", "-e", script], {
    cwd: backendDir,
    env: {
      ...process.env,
      NODE_ENV: "development",
      DATABASE_URL: "postgresql://usuario:senha@127.0.0.1:55432/ciclo_test",
      SESSION_SECRET: "s".repeat(32),
      WEBHOOK_SECRET: "w".repeat(32),
    },
    encoding: "utf8",
  });

  assert.equal(resultado.status, 1);
  assert.match(resultado.stderr, /NODE_ENV=test/);
});

test("config em modo de teste usa o alvo validado", () => {
  assert.equal(config.teste, true);
  assert.deepEqual(validarBancoDeTeste(), {
    host: "127.0.0.1",
    porta: "55432",
    banco: "ciclo_test",
  });
});

