import { randomBytes } from "node:crypto";
import path from "node:path";
import pg from "pg";

const AMBIENTES = new Set(["development", "test", "production"]);

function texto(nome, padrao = "") {
  const valor = (process.env[nome] ?? padrao).trim();
  return valor;
}

function inteiro(nome, padrao) {
  const bruto = texto(nome, String(padrao));
  const numero = Number(bruto);
  if (!Number.isInteger(numero) || numero < 0) {
    throw new Error(`Variavel ${nome} deve ser um inteiro nao negativo.`);
  }
  return numero;
}

function segredoObrigatorio(nome, minimo = 32) {
  const valor = texto(nome);
  if (valor.length < minimo) {
    throw new Error(
      `Variavel ${nome} ausente ou curta demais (minimo ${minimo} caracteres). ` +
        "Gere um valor aleatorio e mantenha apenas no arquivo .env local."
    );
  }
  return valor;
}

const ambiente = texto("NODE_ENV", "development");
if (!AMBIENTES.has(ambiente)) {
  throw new Error(`NODE_ENV invalido: use development, test ou production.`);
}

const appUrl = texto("APP_URL", "http://localhost:3000").replace(/\/+$/, "");

export const config = Object.freeze({
  ambiente,
  producao: ambiente === "production",
  teste: ambiente === "test",
  porta: inteiro("PORT", 3000),
  appUrl,
  databaseUrl: texto("DATABASE_URL"),
  sessionSecret: segredoObrigatorio("SESSION_SECRET"),
  webhookSecret: segredoObrigatorio("WEBHOOK_SECRET"),
  provedorPagamento: texto("PAYMENT_PROVIDER", "simulator"),
  asaas: Object.freeze({
    baseUrl: texto("ASAAS_BASE_URL", "https://api-sandbox.asaas.com/v3"),
    apiKey: texto("ASAAS_API_KEY"),
    webhookToken: texto("ASAAS_WEBHOOK_TOKEN"),
  }),
  mailMode: texto("MAIL_MODE", "file"),
  outboxDir: path.resolve(process.cwd(), ".local-outbox"),
  cookieSecure: ambiente === "production",
  limites: Object.freeze({
    corpoJson: "100kb",
    sessoesPorUsuario: 10,
    tentativasLoginPorConta: 5,
    tentativasLoginPorIp: 20,
    janelaLoginMs: 15 * 60 * 1000,
    bloqueioLoginMs: 15 * 60 * 1000,
    requisicoesPorMinuto: 240,
    jobIntervaloMs: inteiro("JOB_INTERVAL_MS", 2000),
    eventoMaxTentativas: 8,
  }),
});

export function validarConfiguracao() {
  if (!config.databaseUrl) {
    throw new Error("DATABASE_URL nao configurada. Veja backend/.env.example.");
  }
  if (config.producao && !config.appUrl.startsWith("https://")) {
    throw new Error("Em producao APP_URL deve usar https.");
  }
  if (config.teste) {
    validarBancoDeTeste();
  }
  return config;
}

// Os testes de integracao executam TRUNCATE. Antes de qualquer conexao em
// modo de teste, garantimos que o alvo e o banco descartavel dedicado ao CICLO.
//
// O driver pg interpreta a URL com pg-connection-string, que deixa parametros
// de query sobrescreverem host e porta. Por isso recusamos qualquer query
// string e validamos o destino efetivo usando o mesmo parser do driver.
export function validarBancoDeTeste(databaseUrl = config.databaseUrl) {
  if (config.ambiente !== "test") {
    throw new Error(
      "Operacao bloqueada: limpeza de banco permitida apenas com NODE_ENV=test."
    );
  }

  let url;
  try {
    url = new URL(databaseUrl);
  } catch {
    throw new Error("Operacao bloqueada: DATABASE_URL invalida no ambiente de teste.");
  }

  const protocolo = url.protocol.replace(":", "");
  if (protocolo !== "postgres" && protocolo !== "postgresql") {
    throw new Error("Operacao bloqueada: DATABASE_URL de teste deve usar PostgreSQL.");
  }

  // `?host=`, `?port=`, `?db=` e afins alteram a conexao no driver. A URL de
  // teste deve ser estritamente a autoridade + caminho do banco.
  if (url.search !== "") {
    throw new Error(
      "Operacao bloqueada: a DATABASE_URL de teste nao pode conter parametros de query."
    );
  }

  let efetivo;
  try {
    const cliente = new pg.Client({ connectionString: databaseUrl });
    const parametros = cliente.connectionParameters;
    efetivo = {
      host: parametros.host,
      porta: String(parametros.port ?? ""),
      banco: parametros.database,
    };
  } catch {
    throw new Error("Operacao bloqueada: DATABASE_URL invalida no ambiente de teste.");
  }

  if (efetivo.host !== "127.0.0.1") {
    throw new Error(
      `Operacao bloqueada: os testes devem usar o host 127.0.0.1, nao "${efetivo.host ?? "padrao"}".`
    );
  }

  if (efetivo.porta === "5432") {
    throw new Error("Operacao bloqueada: a porta 5432 nao pode ser usada nos testes.");
  }
  if (efetivo.porta !== "5433") {
    throw new Error(
      `Operacao bloqueada: o banco de teste dedicado usa a porta 5433, nao "${efetivo.porta || "padrao"}".`
    );
  }

  if (efetivo.banco !== "ciclo_test") {
    throw new Error(
      `Operacao bloqueada: os testes so podem usar o banco "ciclo_test", nao "${efetivo.banco ?? "padrao"}".`
    );
  }

  return efetivo;
}

export function gerarSegredo() {
  return randomBytes(32).toString("hex");
}
