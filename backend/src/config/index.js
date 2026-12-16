import { randomBytes } from "node:crypto";
import net from "node:net";
import path from "node:path";
import pg from "pg";
import { exigirSslVerificado } from "../shared/tls-db.js";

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

function inteiroPositivo(nome, padrao) {
  const numero = inteiro(nome, padrao);
  if (numero < 1) {
    throw new Error(`Variavel ${nome} deve ser maior que zero.`);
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

function ipOuCidrValido(valor) {
  if (net.isIP(valor)) return true;

  const partes = valor.split("/");
  if (partes.length !== 2) return false;

  const [endereco, prefixo] = partes;
  const familia = net.isIP(endereco);
  if (familia === 0 || !/^\d{1,3}$/.test(prefixo)) return false;

  const numero = Number(prefixo);
  const maximo = familia === 4 ? 32 : 128;
  if (numero < 0 || numero > maximo) return false;

  // Rejeita ranges amplos demais (ex.: 0.0.0.0/0, ::/0) que equivalem a confiar
  // em qualquer proxy/remetente.
  if (numero === 0) return false;

  return true;
}

// Express aceita `false` (nao confiar em proxy) ou uma lista explicita de
// IPs/CIDRs. Nunca aceitamos `true`/`*`: isso faria o Express confiar em
// qualquer X-Forwarded-For e permitiria falsificar o IP usado nos limites.
export function normalizarTrustProxy(valor) {
  const bruto = String(valor ?? "").trim();
  if (!bruto) return false;

  const itens = bruto
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);

  if (itens.length === 0) return false;

  for (const item of itens) {
    if (!ipOuCidrValido(item)) {
      throw new Error(
        `TRUST_PROXY invalido: "${item}". Informe IPs/CIDRs separados por virgula ` +
          "(ex.: 127.0.0.1,10.0.0.0/8) ou deixe vazio para nao confiar em proxies."
      );
    }
  }

  return itens;
}

const ambiente = texto("NODE_ENV", "development");
if (!AMBIENTES.has(ambiente)) {
  throw new Error(`NODE_ENV invalido: use development, test ou production.`);
}

const appUrl = texto("APP_URL", "http://localhost:3000").replace(/\/+$/, "");

const trustProxy = normalizarTrustProxy(texto("TRUST_PROXY"));

const provedorPagamento = texto("PAYMENT_PROVIDER", "simulator");

export const config = Object.freeze({
  ambiente,
  producao: ambiente === "production",
  teste: ambiente === "test",
  porta: inteiro("PORT", 3000),
  appUrl,
  databaseUrl: texto("DATABASE_URL"),
  sessionSecret: segredoObrigatorio("SESSION_SECRET"),
  webhookSecret: segredoObrigatorio("WEBHOOK_SECRET"),
  provedorPagamento,
  // O simulador simula confirmacoes e estornos sem dinheiro real. Ele so pode
  // existir fora de producao; em producao a aplicacao recusa iniciar.
  simuladorHabilitado: ambiente !== "production" && provedorPagamento === "simulator",
  trustProxy,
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
    // Teto global suave por conta: a partir da N-esima tentativa na janela
    // (somando todos os IPs), cada tentativa espera um pouco mais. Nunca
    // bloqueia: serve para encarecer ataque distribuido sem travar a conta.
    loginTentativasGlobais: inteiroPositivo("LOGIN_TENTATIVAS_GLOBAIS", 10),
    loginAtrasoPassoMs: inteiroPositivo("LOGIN_ATRASO_PASSO_MS", 200),
    loginAtrasoMaxMs: inteiroPositivo("LOGIN_ATRASO_MAX_MS", 2000),
    janelaLoginGlobalMs: inteiroPositivo("LOGIN_JANELA_GLOBAL_MS", 60 * 60 * 1000),
    tentativasMfaPorUsuario: inteiroPositivo("MFA_TENTATIVAS_POR_USUARIO", 5),
    tentativasMfaPorIp: inteiroPositivo("MFA_TENTATIVAS_POR_IP", 20),
    janelaMfaMs: inteiroPositivo("MFA_JANELA_MS", 15 * 60 * 1000),
    bloqueioMfaMs: inteiroPositivo("MFA_BLOQUEIO_MS", 15 * 60 * 1000),
    requisicoesPorMinuto: 240,
    // Validade do link de checkout. Passado o prazo, o token deixa de ser aceito.
    tokenCheckoutMs: inteiroPositivo("TOKEN_CHECKOUT_TTL_MS", 30 * 60 * 1000),
    jobIntervaloMs: inteiro("JOB_INTERVAL_MS", 2000),
    eventoMaxTentativas: 8,
  }),
});

export function validarConfiguracao() {
  if (!config.databaseUrl) {
    throw new Error("DATABASE_URL nao configurada. Veja backend/.env.example.");
  }
  // Em producao o banco so pode ser acessado com verificacao completa do
  // certificado e do hostname. Validado antes dos demais checks para nunca
  // iniciar com um modo TLS inseguro.
  if (config.producao) {
    exigirSslVerificado(config.databaseUrl, config.ambiente);
  }
  if (config.producao && config.provedorPagamento === "simulator") {
    throw new Error(
      "O simulador de pagamentos nao pode ser habilitado em producao. " +
        "Configure um provedor real e desative PAYMENT_PROVIDER=simulator."
    );
  }
  if (config.provedorPagamento !== "simulator") {
    throw new Error(
      `PAYMENT_PROVIDER="${config.provedorPagamento}" esta desabilitado. ` +
        "Apenas o provedor simulator e funcional; a integracao externa nao esta habilitada."
    );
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
  if (efetivo.porta !== "55432") {
    throw new Error(
      `Operacao bloqueada: o banco de teste dedicado usa a porta 55432, nao "${efetivo.porta || "padrao"}".`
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

