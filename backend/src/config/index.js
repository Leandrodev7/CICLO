import { randomBytes } from "node:crypto";
import path from "node:path";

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
  return config;
}

export function gerarSegredo() {
  return randomBytes(32).toString("hex");
}
