import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import {
  HOST,
  PORTA,
  RAIZ_PROJETO,
  interpretarPid,
  mesmoCaminho,
  processoEhPostgres,
  resolverDataDir,
  validarDataDir,
} from "../../scripts/postgres-test.mjs";

test("diretorio, host e porta sao fixos e ignoram variaveis externas", () => {
  const pgdataAntes = process.env.PGDATA_TEST;
  const pgportAntes = process.env.PGPORT_TEST;

  try {
    process.env.PGDATA_TEST = "C:\\outro\\cluster";
    process.env.PGPORT_TEST = "5432";

    assert.equal(PORTA, "55432");
    assert.equal(HOST, "127.0.0.1");
    assert.equal(resolverDataDir(), path.join(RAIZ_PROJETO, ".pgdata-test-55432"));
  } finally {
    if (pgdataAntes === undefined) delete process.env.PGDATA_TEST;
    else process.env.PGDATA_TEST = pgdataAntes;

    if (pgportAntes === undefined) delete process.env.PGPORT_TEST;
    else process.env.PGPORT_TEST = pgportAntes;
  }
});

test("rejeita diretorio de dados fora do projeto", () => {
  assert.throws(() => validarDataDir("C:\\outro\\cluster"), /Operacao bloqueada/);
});

test("rejeita diretorio dentro do projeto que nao e o .pgdata-test-55432", () => {
  assert.throws(
    () => validarDataDir(path.join(RAIZ_PROJETO, "backend")),
    /Operacao bloqueada/
  );
});

const dataDirPadrao = resolverDataDir();
test(
  "aceita o cluster dedicado existente",
  { skip: !existsSync(path.join(dataDirPadrao, "PG_VERSION")) },
  () => {
    const real = validarDataDir(dataDirPadrao);
    assert.ok(mesmoCaminho(real, dataDirPadrao));
  }
);

test("interpreta um postmaster.pid valido", () => {
  const conteudo = [
    "4242",
    "C:/Users/Lenovo Inc/Documents/CICLO/.pgdata-test-55432",
    "1700000000",
    "55432",
    "",
    "127.0.0.1",
    "",
    "ready",
    "",
  ].join("\n");

  assert.deepEqual(interpretarPid(conteudo), {
    pid: 4242,
    diretorio: "C:/Users/Lenovo Inc/Documents/CICLO/.pgdata-test-55432",
    porta: "55432",
  });
});

test("rejeita postmaster.pid invalido", () => {
  assert.throws(() => interpretarPid("lixo"), /postmaster.pid invalido/);
  assert.throws(() => interpretarPid(""), /postmaster.pid invalido/);
});

test("processoEhPostgres recusa o proprio processo Node", () => {
  assert.equal(processoEhPostgres(process.pid), false);
});

