import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const moduloMailer = pathToFileURL(
  path.join(backendDir, "src", "shared", "mailer.js")
).href;
const moduloAuthService = pathToFileURL(
  path.join(backendDir, "src", "modules", "authentication", "service.js")
).href;

const LINK_SECRETO = "TOKEN-SUPER-SECRETO-NAO-PODE-VAZAR";

function diretorioTemporario() {
  return mkdtempSync(path.join(os.tmpdir(), "ciclo-p1a-mailer-"));
}

// O modo local tambem registra log no stdout; o resultado do script e a
// ultima linha JSON.
function resultadoDoScript(stdout) {
  const linhas = stdout
    .split(/\r?\n/)
    .map((linha) => linha.trim())
    .filter(Boolean);
  return JSON.parse(linhas[linhas.length - 1]);
}

function executarMailer({ ambiente, mailMode, falhaSimulada = false }) {
  const cwd = diretorioTemporario();
  const script = `import(${JSON.stringify(moduloMailer)}).then(async (m) => {
    try {
      await m.enviarEmail({
        para: "destinatario@ciclo.local",
        assunto: "Teste de envio",
        texto: "Corpo do e-mail.",
        link: "https://ciclo.example/redefinir-senha?token=${LINK_SECRETO}",
      });
      console.log(JSON.stringify({ ok: true }));
    } catch (erro) {
      console.log(JSON.stringify({ ok: false, codigo: erro.codigo ?? null }));
    }
  });`;

  const env = {
    ...process.env,
    NODE_ENV: ambiente,
    APP_URL: "https://ciclo.example",
    DATABASE_URL: "postgresql://usuario:senha@127.0.0.1:55432/ciclo_test",
    SESSION_SECRET: "s".repeat(32),
    WEBHOOK_SECRET: "w".repeat(32),
    MAIL_MODE: mailMode,
  };
  delete env.CICLO_TESTE_FALHA_EMAIL;
  if (falhaSimulada) env.CICLO_TESTE_FALHA_EMAIL = "1";

  const resultado = spawnSync(process.execPath, ["--input-type=module", "-e", script], {
    cwd,
    env,
    encoding: "utf8",
  });

  return {
    cwd,
    status: resultado.status,
    stdout: resultado.stdout.trim(),
    stderr: resultado.stderr,
    saida: `${resultado.stdout}\n${resultado.stderr}`,
    outbox: path.join(cwd, ".local-outbox", "emails.jsonl"),
  };
}

test("producao nao grava e-mail em arquivo nem expoe o token", () => {
  const r = executarMailer({ ambiente: "production", mailMode: "file" });

  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(resultadoDoScript(r.stdout), { ok: false, codigo: "email_indisponivel" });
  assert.equal(existsSync(r.outbox), false);
  assert.equal(r.saida.includes(LINK_SECRETO), false);
});

test("producao recusa o adaptador de console sem simular envio", () => {
  const r = executarMailer({ ambiente: "production", mailMode: "console" });

  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(resultadoDoScript(r.stdout), { ok: false, codigo: "email_indisponivel" });
  assert.equal(r.saida.includes(LINK_SECRETO), false);
});

test("desenvolvimento continua gravando o e-mail local", () => {
  const r = executarMailer({ ambiente: "development", mailMode: "file" });

  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(resultadoDoScript(r.stdout), { ok: true });
  assert.equal(existsSync(r.outbox), true);

  const conteudo = readFileSync(r.outbox, "utf8");
  assert.match(conteudo, /destinatario@ciclo\.local/);
  assert.ok(conteudo.includes(LINK_SECRETO));
});

test("producao falha os fluxos dependentes de envio sem emitir token", () => {
  const cwd = diretorioTemporario();
  const script = `import(${JSON.stringify(moduloAuthService)}).then(async (m) => {
    const saida = {};
    try {
      await m.registrarCliente(
        { email: "novo@ciclo.local", senha: "SenhaForte123!", nomeCompleto: "Novo" },
        {}
      );
      saida.cadastro = "ok";
    } catch (erro) {
      saida.cadastro = erro.codigo ?? "erro";
    }
    saida.redefinicao = await m.solicitarRedefinicao("novo@ciclo.local", {});
    saida.reenvio = await m.reenviarVerificacao("novo@ciclo.local", {});
    console.log(JSON.stringify(saida));
  });`;

  const resultado = spawnSync(process.execPath, ["--input-type=module", "-e", script], {
    cwd,
    env: {
      ...process.env,
      NODE_ENV: "production",
      APP_URL: "https://ciclo.example",
      DATABASE_URL: "postgresql://usuario:senha@127.0.0.1:5432/ciclo",
      SESSION_SECRET: "s".repeat(32),
      WEBHOOK_SECRET: "w".repeat(32),
      MAIL_MODE: "file",
    },
    encoding: "utf8",
  });

  assert.equal(resultado.status, 0, resultado.stderr);
  assert.deepEqual(resultadoDoScript(resultado.stdout), {
    cadastro: "email_indisponivel",
    redefinicao: { enviado: false },
    reenvio: { enviado: false },
  });
  assert.equal(`${resultado.stdout}\n${resultado.stderr}`.includes(LINK_SECRETO), false);
  assert.equal(existsSync(path.join(cwd, ".local-outbox")), false);
});

test("falha de envio simulada nao grava arquivo nem expoe o token", () => {
  const r = executarMailer({
    ambiente: "test",
    mailMode: "console",
    falhaSimulada: true,
  });

  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(resultadoDoScript(r.stdout), { ok: false, codigo: "email_indisponivel" });
  assert.equal(existsSync(r.outbox), false);
  assert.equal(r.saida.includes(LINK_SECRETO), false);
});

