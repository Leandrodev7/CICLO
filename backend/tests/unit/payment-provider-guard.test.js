import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const moduloConfig = pathToFileURL(
  path.join(backendDir, "src", "config", "index.js")
).href;

const scriptValidacao = `import(${JSON.stringify(moduloConfig)}).then((m) => {
  try { m.validarConfiguracao(); process.exit(0); }
  catch (erro) { console.error(erro.message); process.exit(1); }
});`;

function validarComProvedor(provedor) {
  return spawnSync(process.execPath, ["--input-type=module", "-e", scriptValidacao], {
    cwd: backendDir,
    env: {
      ...process.env,
      NODE_ENV: "test",
      DATABASE_URL: "postgresql://usuario:senha@127.0.0.1:55432/ciclo_test",
      SESSION_SECRET: "s".repeat(32),
      WEBHOOK_SECRET: "w".repeat(32),
      PAYMENT_PROVIDER: provedor,
    },
    encoding: "utf8",
  });
}

function validarEmProducao(provedor) {
  return spawnSync(process.execPath, ["--input-type=module", "-e", scriptValidacao], {
    cwd: backendDir,
    env: {
      ...process.env,
      NODE_ENV: "production",
      APP_URL: "https://ciclo.example",
      DATABASE_URL: "postgresql://usuario:senha@127.0.0.1:5432/ciclo?sslmode=verify-full",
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

test("mantem o simulador funcional fora de producao", () => {
  const resultado = validarComProvedor("simulator");

  assert.equal(resultado.status, 0, resultado.stderr);
});

test("recusa iniciar producao com o simulador habilitado", () => {
  const resultado = validarEmProducao("simulator");

  assert.equal(resultado.status, 1);
  assert.match(resultado.stderr, /producao/i);
  assert.match(resultado.stderr, /simulador/i);
});

test("em producao o simulador fica desabilitado mesmo antes da rota", () => {
  // Defesa em profundidade: a flag que protege a rota publica nunca e
  // verdadeira em producao.
  const script = `import(${JSON.stringify(moduloConfig)}).then((m) => {
    console.log(String(m.config.simuladorHabilitado));
  });`;

  const resultado = spawnSync(process.execPath, ["--input-type=module", "-e", script], {
    cwd: backendDir,
    env: {
      ...process.env,
      NODE_ENV: "production",
      APP_URL: "https://ciclo.example",
      DATABASE_URL: "postgresql://usuario:senha@127.0.0.1:5432/ciclo?sslmode=verify-full",
      SESSION_SECRET: "s".repeat(32),
      WEBHOOK_SECRET: "w".repeat(32),
      PAYMENT_PROVIDER: "simulator",
    },
    encoding: "utf8",
  });

  assert.equal(resultado.status, 0, resultado.stderr);
  assert.equal(resultado.stdout.trim(), "false");
});

