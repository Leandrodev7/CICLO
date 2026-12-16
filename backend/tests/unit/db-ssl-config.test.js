import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import pg from "pg";
import {
  exigirSslVerificado,
  montarConfiguracaoBanco,
} from "../../src/shared/tls-db.js";

const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const raizProjeto = path.resolve(backendDir, "..");
const moduloDb = pathToFileURL(path.join(backendDir, "src", "shared", "db.js")).href;
const moduloConfig = pathToFileURL(path.join(backendDir, "src", "config", "index.js")).href;

// Em producao o pg faz primeiro o SSLRequest do protocolo PostgreSQL e so
// depois o handshake TLS. Por isso os testes de ponta a ponta usam o cluster
// descartavel (.pgdata-test-55432, 127.0.0.1:55432) com ssl = on e certificado autoassinado
// gerado sem CA publica.
function urlDeTesteComHostLocal() {
  const bruta = process.env.DATABASE_URL;
  if (!bruta) return null;
  try {
    const url = new URL(bruta);
    url.hostname = "localhost";
    return url;
  } catch {
    return null;
  }
}

function lerCertificadoDoCluster() {
  const arquivo = path.join(raizProjeto, ".pgdata-test-55432", "server.crt");
  return existsSync(arquivo) ? readFileSync(arquivo, "utf8") : null;
}

let estadoTls;

async function ambienteTls() {
  if (estadoTls) return estadoTls;

  const url = urlDeTesteComHostLocal();
  if (!url) {
    estadoTls = { disponivel: false, motivo: "DATABASE_URL ausente" };
    return estadoTls;
  }

  const certificado = lerCertificadoDoCluster();
  if (!certificado) {
    estadoTls = { disponivel: false, motivo: "certificado do cluster ausente (.pgdata-test-55432/server.crt)" };
    return estadoTls;
  }

  const cliente = new pg.Client({ connectionString: url.toString() });
  try {
    await cliente.connect();
    const { rows } = await cliente.query("SHOW ssl");
    estadoTls =
      rows[0].ssl === "on"
        ? { disponivel: true, url, certificado }
        : { disponivel: false, motivo: "cluster de teste sem ssl = on" };
  } catch (erro) {
    estadoTls = { disponivel: false, motivo: `cluster indisponivel: ${erro.message}` };
  } finally {
    try {
      await cliente.end();
    } catch {
      // conexao ja encerrada
    }
  }
  return estadoTls;
}

async function erroDeConexao({ connectionString, ssl }) {
  const cliente = new pg.Client({ connectionString, ssl });
  try {
    await cliente.connect();
    return null;
  } catch (erro) {
    return erro;
  } finally {
    try {
      await cliente.end();
    } catch {
      // conexao ja encerrada
    }
  }
}

function validarConfiguracaoProducao(databaseUrl) {
  const script = `import(${JSON.stringify(moduloConfig)}).then((m) => {
    try { m.validarConfiguracao(); console.log("OK"); }
    catch (erro) { console.error(erro.message); process.exit(1); }
  });`;

  return spawnSync(process.execPath, ["--input-type=module", "-e", script], {
    cwd: backendDir,
    env: {
      ...process.env,
      NODE_ENV: "production",
      APP_URL: "https://ciclo.example",
      DATABASE_URL: databaseUrl,
      SESSION_SECRET: "s".repeat(32),
      WEBHOOK_SECRET: "w".repeat(32),
      PAYMENT_PROVIDER: "simulator",
    },
    encoding: "utf8",
  });
}

test("producao aceita apenas sslmode=verify-full", () => {
  const ssl = exigirSslVerificado(
    "postgresql://usuario:senha@db.exemplo.com:5432/ciclo?sslmode=verify-full",
    "production"
  );
  assert.deepEqual(ssl, { rejectUnauthorized: true });
});

test("producao recusa sslmode ausente ou inseguro", () => {
  const base = "postgresql://usuario:senha@db.exemplo.com:5432/ciclo";
  const invalidos = [
    "",
    "?sslmode=require",
    "?sslmode=prefer",
    "?sslmode=disable",
    "?sslmode=allow",
    "?sslmode=verify-ca",
    "?sslmode=no-verify",
    "?sslmode=VERIFY-FULL",
    "?sslmode=",
    "?sslmode=verify-full&sslmode=require",
  ];
  for (const sufixo of invalidos) {
    assert.throws(
      () => exigirSslVerificado(`${base}${sufixo}`, "production"),
      /sslmode|DATABASE_URL/i,
      `deveria recusar: ${sufixo || "(ausente)"}`
    );
  }
});

test("producao recusa protocolo nao PostgreSQL e URL invalida", () => {
  assert.throws(
    () => exigirSslVerificado("mysql://usuario:senha@db:3306/ciclo?sslmode=verify-full", "production"),
    /protocolo/i
  );
  assert.throws(
    () => exigirSslVerificado("nao-e-uma-url", "production"),
    /DATABASE_URL/i
  );
});

test("fora de producao mantem a conexao local sem TLS", () => {
  for (const ambiente of ["development", "test"]) {
    assert.equal(
      exigirSslVerificado("postgresql://usuario:senha@127.0.0.1:55432/ciclo_test", ambiente),
      null
    );
    assert.deepEqual(
      montarConfiguracaoBanco("postgresql://usuario:senha@127.0.0.1:55432/ciclo_test", ambiente),
      { connectionString: "postgresql://usuario:senha@127.0.0.1:55432/ciclo_test" }
    );
  }
});

test("configuracao de producao remove parametros SSL da URL e injeta ssl explicito", () => {
  const opcoes = montarConfiguracaoBanco(
    "postgresql://usuario:senha@db.exemplo.com:5432/ciclo?sslmode=verify-full&ssl=true&sslrootcert=%2Ftmp%2Fca.pem&application_name=ciclo",
    "production"
  );

  const url = new URL(opcoes.connectionString);
  for (const parametro of ["sslmode", "ssl", "sslrootcert"]) {
    assert.equal(url.searchParams.has(parametro), false, `${parametro} deveria ser removido`);
  }
  assert.equal(url.searchParams.get("application_name"), "ciclo");
  assert.deepEqual(opcoes.ssl, { rejectUnauthorized: true });
});

test("montagem do pool nunca rebaixa a verificacao de TLS em producao", () => {
  const casos = [
    "",
    "?sslmode=require",
    "?sslmode=prefer",
    "?sslmode=disable",
    "?sslmode=verify-ca",
    "?sslmode=no-verify",
    "?ssl=false",
  ];
  for (const sufixo of casos) {
    const opcoes = montarConfiguracaoBanco(
      `postgresql://usuario:senha@db.exemplo.com:5432/ciclo${sufixo}`,
      "production"
    );
    assert.deepEqual(
      opcoes.ssl,
      { rejectUnauthorized: true },
      `nao pode rebaixar com ${sufixo || "(ausente)"}`
    );
    const url = new URL(opcoes.connectionString);
    assert.equal(url.searchParams.has("sslmode"), false);
    assert.equal(url.searchParams.has("ssl"), false);
  }
});

test("inicializacao em producao recusa sslmode inseguro ou ausente", () => {
  for (const modo of ["require", "prefer", "disable", "allow", "verify-ca", "no-verify"]) {
    const resultado = validarConfiguracaoProducao(
      `postgresql://usuario:senha@db.exemplo.com:5432/ciclo?sslmode=${modo}`
    );
    assert.equal(resultado.status, 1, `${modo}: ${resultado.stdout}${resultado.stderr}`);
    assert.match(resultado.stderr, /sslmode|verify-full/i, modo);
  }

  const ausente = validarConfiguracaoProducao(
    "postgresql://usuario:senha@db.exemplo.com:5432/ciclo"
  );
  assert.equal(ausente.status, 1);
  assert.match(ausente.stderr, /sslmode|verify-full/i);
});

test("inicializacao em producao aceita verify-full e segue para os demais checks", () => {
  const resultado = validarConfiguracaoProducao(
    "postgresql://usuario:senha@db.exemplo.com:5432/ciclo?sslmode=verify-full"
  );
  // Continua falhando por causa das regras preexistentes de provedor em
  // producao, mas nao mais por SSL.
  assert.equal(resultado.status, 1);
  assert.doesNotMatch(resultado.stderr, /sslmode|verify-full/i);
  assert.match(resultado.stderr, /simulador|producao/i);
});

test("pg rejeita certificado nao confiavel no modo verify-full", async (t) => {
  const ambiente = await ambienteTls();
  if (!ambiente.disponivel) {
    t.skip(ambiente.motivo);
    return;
  }

  const erro = await erroDeConexao({
    connectionString: ambiente.url.toString(),
    ssl: { rejectUnauthorized: true },
  });
  assert.ok(erro, "a conexao deveria falhar");
  assert.match(
    `${erro.code} ${erro.message}`,
    /self.signed|certificate|CERT/i,
    `erro inesperado: ${erro.code} ${erro.message}`
  );
});

test("pg rejeita hostname incorreto mesmo com certificado confiavel", async (t) => {
  const ambiente = await ambienteTls();
  if (!ambiente.disponivel) {
    t.skip(ambiente.motivo);
    return;
  }

  const erro = await erroDeConexao({
    connectionString: ambiente.url.toString(),
    ssl: { rejectUnauthorized: true, ca: ambiente.certificado },
  });
  assert.ok(erro, "a conexao deveria falhar");
  assert.equal(erro.code, "ERR_TLS_CERT_ALTNAME_INVALID", erro.message);
});

test("db.js em producao usa ssl explicito e falha contra certificado invalido", async (t) => {
  const ambiente = await ambienteTls();
  if (!ambiente.disponivel) {
    t.skip(ambiente.motivo);
    return;
  }

  const url = new URL(ambiente.url);
  url.searchParams.set("sslmode", "verify-full");

  const script = `import(${JSON.stringify(moduloDb)}).then(async (m) => {
    try {
      await m.consultar("SELECT 1");
      console.log("CONECTOU");
    } catch (erro) {
      console.error("FALHA:" + erro.message);
      process.exit(2);
    }
  });`;

  const resultado = spawnSync(process.execPath, ["--input-type=module", "-e", script], {
    cwd: backendDir,
    env: {
      ...process.env,
      NODE_ENV: "production",
      APP_URL: "https://ciclo.example",
      DATABASE_URL: url.toString(),
      SESSION_SECRET: "s".repeat(32),
      WEBHOOK_SECRET: "w".repeat(32),
      PAYMENT_PROVIDER: "simulator",
    },
    encoding: "utf8",
    timeout: 30_000,
  });

  assert.equal(resultado.status, 2, `${resultado.stdout}\n${resultado.stderr}`);
  assert.doesNotMatch(resultado.stdout, /CONECTOU/);
  assert.match(resultado.stderr, /self.signed|certificate|CERT/i);
});

