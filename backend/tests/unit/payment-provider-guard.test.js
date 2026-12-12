import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const moduloConfig = pathToFileURL(
  path.join(backendDir, "src", "config", "index.js")
).href;

function validarComProvedor(provedor) {
  const script = `import(${JSON.stringify(moduloConfig)}).then((m) => {
    try { m.validarConfiguracao(); process.exit(0); }
    catch (erro) { console.error(erro.message); process.exit(1); }
  });`;

  return spawnSync(process.execPath, ["--input-type=module", "-e", script], {
    cwd: backendDir,
    env: {
      ...process.env,
      NODE_ENV: "test",
      DATABASE_URL: "postgresql://usuario:senha@127.0.0.1:5433/ciclo_test",
      SESSION_SECRET: "s".repeat(32),
      WEBHOOK_SECRET: "w".repeat(32),
      PAYMENT_PROVIDER: provedor,
    },
    encoding: "utf8",
  });
}

test("bloqueia a inicializacao com PAYMENT_PROVIDER=asaas", () => {
  const resultado = validarComProvedor("asaas");

  assert.equal(resultado.status, 1);
  assert.match(resultado.stderr, /desabilitado/);
  assert.match(resultado.stderr, /asaas/);
});

test("mantem o simulador funcional", () => {
  const resultado = validarComProvedor("simulator");

  assert.equal(resultado.status, 0, resultado.stderr);
});
