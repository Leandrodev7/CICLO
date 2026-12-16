import { spawn } from "node:child_process";
import { setTimeout as esperar } from "node:timers/promises";
import { mkdir, writeFile, unlink } from "node:fs/promises";
import { createHash } from "node:crypto";
import { readFile, mkdtemp } from "node:fs/promises";
import { join } from "node:path";

const npx = process.platform === "win32" ? "npx.cmd" : "npx";
const porta = 8791;
const origem = `http://127.0.0.1:${porta}`;

function executar(comando, args, opcoes = {}) {
  return new Promise((resolve, reject) => {
    const processo = spawn(comando, args, {
      stdio: "inherit",
      shell: process.platform === "win32" && comando === npx,
      ...opcoes,
    });
    processo.on("exit", (codigo) => codigo === 0 ? resolve() : reject(new Error(`${comando} saiu com codigo ${codigo}`)));
  });
}

async function aguardarWorker() {
  for (let i = 0; i < 40; i += 1) {
    try {
      const resposta = await fetch(`${origem}/api/health`);
      if (resposta.status === 200) {
        await fetch(`${origem}/cdn-cgi/local/scheduled`).catch(() => {});
        return;
      }
    } catch {}
    await esperar(250);
  }
  throw new Error("Worker local nao iniciou.");
}

const persistDir = await mkdtemp("C:\\tmp\\ciclo-worker-tests-");
await executar(npx, ["wrangler", "d1", "migrations", "apply", "ciclo", "--local", "--persist-to", persistDir]);

const hash = "$argon2id$v=19$m=19456,t=2,p=1$sx40gfNQBgKkoXyfNZm8aw$4AIMlbQgv9sAoRm94A-tQAO51TjvryvzeyEEcMfu4Z0";
const tokenVerificacao = "verify-worker-token-1234567890";
const tokenRedefinicao = "reset-worker-token-1234567890";
const hashVerificacao = createHash("sha256").update(tokenVerificacao).digest("base64url");
const hashRedefinicao = createHash("sha256").update(tokenRedefinicao).digest("base64url");
const sql = [
  `INSERT INTO usuarios (id,email,senha_hash,papel) VALUES ('u-admin-workers','admin@workers.local','${hash}','admin');`,
  `INSERT INTO usuarios (id,email,senha_hash,papel,mfa_habilitado,mfa_segredo) VALUES ('u-mfa-workers','mfa@workers.local','${hash}','admin',1,'JBSWY3DPEHPK3PXP');`,
  `INSERT INTO usuarios (id,email,senha_hash,papel,email_verificado_em) VALUES ('u-cliente-workers','cliente@workers.local','${hash}','cliente','2026-01-01T00:00:00.000Z');`,
  `INSERT INTO clientes (id,usuario_id,nome_completo) VALUES ('c-workers','u-cliente-workers','Cliente Worker');`,
  `INSERT INTO planos (id,nome,preco_centavos,periodicidade,ativo) VALUES ('p-cron','Plano Cron',1000,'mensal',1);`,
  `INSERT INTO assinaturas (id,cliente_id,plano_id,situacao,plano_nome,preco_centavos,periodicidade,criada_em) VALUES ('s-cron','c-workers','p-cron','pending_checkout','Plano Cron',1000,'mensal','2020-01-01T00:00:00.000Z');`,
  `INSERT INTO usuarios (id,email,senha_hash,papel) VALUES ('u-verificar-workers','verificar@workers.local','${hash}','cliente');`,
  `INSERT INTO clientes (id,usuario_id,nome_completo) VALUES ('c-verificar','u-verificar-workers','Cliente Verificar');`,
  `INSERT INTO tokens_autenticacao (id,usuario_id,finalidade,token_hash,expira_em) VALUES ('t-verificar','u-verificar-workers','verificar_email','${hashVerificacao}','2099-12-31T23:59:59.000Z');`,
  `INSERT INTO usuarios (id,email,senha_hash,papel) VALUES ('u-reset-workers','reset@workers.local','${hash}','cliente');`,
  `INSERT INTO clientes (id,usuario_id,nome_completo) VALUES ('c-reset','u-reset-workers','Cliente Reset');`,
  `INSERT INTO tokens_autenticacao (id,usuario_id,finalidade,token_hash,expira_em) VALUES ('t-reset','u-reset-workers','redefinir_senha','${hashRedefinicao}','2099-12-31T23:59:59.000Z');`,
].join(" ");
await mkdir(".tmp", { recursive: true });
const fixture = ".tmp/workers-fixture.sql";
await writeFile(fixture, sql, "utf8");
try {
  await executar(npx, ["wrangler", "d1", "execute", "ciclo", "--local", "--file", fixture, "--persist-to", persistDir]);
} finally {
  await unlink(fixture).catch(() => {});
}

const servidor = spawn(npx, ["wrangler", "dev", "--local", "--port", String(porta), "--ip", "127.0.0.1", "--persist-to", persistDir], {
  stdio: "inherit",
  shell: process.platform === "win32",
});

try {
  await aguardarWorker();
  let webhookSecret = "";
  try {
    const envTexto = await readFile(".env", "utf8");
    webhookSecret = envTexto
      .split(/\r?\n/)
      .find((linha) => linha.startsWith("WEBHOOK_SECRET="))
      ?.slice("WEBHOOK_SECRET=".length)
      ?.trim() || "";
  } catch {}
  await executar(process.execPath, ["--test", "--test-concurrency=1", "tests/workers/worker.test.js"], {
    cwd: process.cwd(),
    env: { ...process.env, WORKER_TEST_WEBHOOK_SECRET: webhookSecret },
  });
} finally {
  const encerrar = async () => {
    if (!servidor.pid) return;
    if (process.platform === "win32") {
      await executar("taskkill", ["/PID", String(servidor.pid), "/T", "/F"]).catch(() => {});
    } else {
      servidor.kill("SIGTERM");
      await new Promise((resolve) => {
        const limite = setTimeout(() => { try { servidor.kill("SIGKILL"); } catch {} resolve(); }, 5000);
        servidor.once("exit", () => { clearTimeout(limite); resolve(); });
      });
    }
  };
  try {
    await encerrar();
  } finally {
    if (process.platform === "win32") {
      const ps = "$ids = Get-NetTCPConnection -LocalPort " + porta + " -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique; foreach($id in $ids){ if($id){ try { taskkill /PID $id /T /F | Out-Null } catch {} } }";
      await executar("powershell", ["-NoProfile", "-Command", ps]).catch(() => {});
    }
  }
}
