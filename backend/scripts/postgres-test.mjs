#!/usr/bin/env node
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Controla o cluster PostgreSQL dedicado aos testes do CICLO.
// Dados fixos em <raiz do projeto>/.pgdata, porta 55432, somente 127.0.0.1. Pode ser sobrescrito por CICLO_TEST_PGPORT/PGDATA para cluster descartavel local.
// Nenhuma variavel de ambiente redireciona diretorio ou porta, e o script
// nunca toca no servico global do PostgreSQL nem em outro cluster.

const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const RAIZ_PROJETO = path.resolve(backendDir, "..");
export const HOST = "127.0.0.1";
export const PORTA = (process.env.CICLO_TEST_PGPORT ?? '55432').trim() || '55432';

export function resolverDataDir(raiz = RAIZ_PROJETO) {
  return path.join(path.resolve(raiz), ".pgdata-test-55432");
}

function normalizar(caminho) {
  const resolvido = path.resolve(caminho).replace(/[\\/]+$/, "");
  return process.platform === "win32" ? resolvido.toLowerCase() : resolvido;
}

export function mesmoCaminho(a, b) {
  return normalizar(a) === normalizar(b);
}

function contidoEm(caminho, raiz) {
  const alvo = normalizar(caminho);
  const base = normalizar(raiz);
  return alvo === base || alvo.startsWith(`${base}${path.sep}`);
}

export function validarDataDir(dataDir = resolverDataDir(), raiz = RAIZ_PROJETO) {
  const esperado = resolverDataDir(raiz);
  const absoluto = path.resolve(dataDir);

  if (!mesmoCaminho(absoluto, esperado)) {
    throw new Error(
      `Operacao bloqueada: o cluster de teste deve ficar em ${esperado}, nao em ${absoluto}.`
    );
  }
  if (!existsSync(path.join(absoluto, "PG_VERSION"))) {
    throw new Error(`Cluster de teste nao encontrado em ${absoluto}.`);
  }

  const real = realpathSync(absoluto);
  const raizReal = realpathSync(path.resolve(raiz));
  if (!contidoEm(real, raizReal)) {
    throw new Error("Operacao bloqueada: o cluster de teste esta fora do projeto CICLO.");
  }
  return real;
}

export function interpretarPid(conteudo) {
  const linhas = String(conteudo).split(/\r?\n/);
  const pid = Number.parseInt((linhas[0] ?? "").trim(), 10);
  const diretorio = (linhas[1] ?? "").trim();
  const porta = (linhas[3] ?? "").trim();

  if (!Number.isInteger(pid) || pid <= 0 || !diretorio || !porta) {
    throw new Error(
      "postmaster.pid invalido: nao foi possivel identificar o processo do cluster."
    );
  }
  return { pid, diretorio, porta };
}

export function lerPidFile(dataDir) {
  return interpretarPid(readFileSync(path.join(dataDir, "postmaster.pid"), "utf8"));
}

export function processoExiste(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (erro) {
    return erro.code === "EPERM";
  }
}

export function processoEhPostgres(pid) {
  if (!processoExiste(pid)) return false;

  if (process.platform === "win32") {
    const resultado = spawnSync(
      "tasklist",
      ["/FI", `PID eq ${pid}`, "/FO", "CSV", "/NH"],
      { encoding: "utf8" }
    );
    return resultado.status === 0 && /"postgres(\.exe)?"/i.test(resultado.stdout ?? "");
  }

  const resultado = spawnSync("ps", ["-p", String(pid), "-o", "comm="], {
    encoding: "utf8",
  });
  return resultado.status === 0 && /postgres/i.test(resultado.stdout ?? "");
}

function localizarBinario(nome) {
  if (process.platform === "win32") {
    const candidatos = [
      "C:\\Program Files\\PostgreSQL\\18\\bin",
      "C:\\Program Files\\PostgreSQL\\17\\bin",
      "C:\\Program Files\\PostgreSQL\\16\\bin",
    ];
    for (const diretorio of candidatos) {
      const executavel = path.join(diretorio, `${nome}.exe`);
      if (existsSync(executavel)) return executavel;
    }
  }

  // Fora do Windows, confia no PATH.
  return nome;
}

function executar(nome, args, { herdar = false } = {}) {
  const resultado = spawnSync(localizarBinario(nome), args, {
    stdio: herdar ? "inherit" : "pipe",
    encoding: "utf8",
  });
  if (resultado.error) {
    throw new Error(`Nao foi possivel executar ${nome}: ${resultado.error.message}`);
  }
  return resultado;
}

function clusterRodando(dataDir) {
  return executar("pg_ctl", ["-D", dataDir, "status"]).status === 0;
}

function aceitaConexoes() {
  return executar("pg_isready", ["-h", HOST, "-p", PORTA, "-q"]).status === 0;
}

export function verificarInstancia(dataDir) {
  if (!clusterRodando(dataDir)) {
    return { ativo: false };
  }

  const info = lerPidFile(dataDir);
  if (!mesmoCaminho(info.diretorio, dataDir)) {
    throw new Error(
      "Operacao bloqueada: o PID ativo pertence a outro diretorio de dados."
    );
  }
  if (info.porta !== PORTA) {
    throw new Error(
      `Operacao bloqueada: o cluster ativo usa a porta ${info.porta}, nao ${PORTA}.`
    );
  }
  if (!processoExiste(info.pid)) {
    throw new Error(
      `Operacao bloqueada: o PID ${info.pid} do postmaster.pid nao esta ativo.`
    );
  }
  if (!processoEhPostgres(info.pid)) {
    throw new Error(
      `Operacao bloqueada: o PID ${info.pid} nao corresponde a um processo PostgreSQL.`
    );
  }
  if (!aceitaConexoes()) {
    throw new Error(
      `O cluster esta ativo, mas nao aceita conexoes em ${HOST}:${PORTA}.`
    );
  }

  return { ativo: true, pid: info.pid, porta: info.porta };
}

function iniciar(dataDir) {
  const estado = verificarInstancia(dataDir);
  if (estado.ativo) {
    console.log(
      `Cluster de teste ja esta ativo em ${HOST}:${PORTA} (PID ${estado.pid}).`
    );
    return 0;
  }

  const resultado = executar(
    "pg_ctl",
    [
      "-D",
      dataDir,
      "-l",
      path.join(dataDir, "server.log"),
      "-o",
      `-p ${PORTA} -h ${HOST}`,
      "start",
    ],
    { herdar: true }
  );
  if (resultado.status !== 0) return resultado.status ?? 1;

  const depois = verificarInstancia(dataDir);
  if (!depois.ativo) {
    console.error("O cluster iniciou, mas a instancia nao foi confirmada.");
    return 1;
  }
  console.log(`Cluster de teste ativo em ${HOST}:${PORTA} (PID ${depois.pid}).`);
  return 0;
}

function parar(dataDir) {
  const estado = verificarInstancia(dataDir);
  if (!estado.ativo) {
    console.log("Cluster de teste ja esta parado.");
    return 0;
  }

  const resultado = executar(
    "pg_ctl",
    ["-D", dataDir, "-m", "fast", "stop"],
    { herdar: true }
  );
  return resultado.status ?? 1;
}

function mostrarStatus(dataDir) {
  const estado = verificarInstancia(dataDir);
  if (!estado.ativo) {
    console.log(`Cluster de teste parado (${dataDir}).`);
    return 3;
  }

  console.log(
    `Cluster de teste ativo: PID ${estado.pid} em ${HOST}:${PORTA} (${dataDir}).`
  );
  return 0;
}

export function executarAcao(acao) {
  const dataDir = validarDataDir(resolverDataDir());

  if (acao === "start") return iniciar(dataDir);
  if (acao === "stop") return parar(dataDir);
  if (acao === "status") return mostrarStatus(dataDir);

  console.error("Uso: node scripts/postgres-test.mjs [start|stop|status]");
  return 2;
}

const executadoDiretamente = Boolean(
  process.argv[1] && mesmoCaminho(process.argv[1], fileURLToPath(import.meta.url))
);

if (executadoDiretamente) {
  try {
    const acao = (process.argv[2] ?? "status").toLowerCase();
    process.exit(executarAcao(acao));
  } catch (erro) {
    console.error(erro.message);
    process.exit(1);
  }
}


