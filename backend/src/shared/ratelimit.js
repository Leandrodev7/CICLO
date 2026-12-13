import { config } from "../config/index.js";
import { consultar } from "./db.js";
import { sha256 } from "./security.js";

export async function verificarBloqueio(chave) {
  const { rows } = await consultar(
    "SELECT bloqueado_ate FROM limites_tentativas WHERE chave = $1",
    [chave]
  );
  if (!rows[0]?.bloqueado_ate) return 0;
  const restante = new Date(rows[0].bloqueado_ate).getTime() - Date.now();
  return restante > 0 ? restante : 0;
}

export async function registrarFalha(chave, { limite, janelaMs, bloqueioMs }) {
  const segundosJanela = Math.max(1, Math.round(janelaMs / 1000));
  const segundosBloqueio = Math.max(1, Math.round(bloqueioMs / 1000));

  const { rows } = await consultar(
    `INSERT INTO limites_tentativas (chave, contador, janela_inicio)
     VALUES ($1, 1, now())
     ON CONFLICT (chave) DO UPDATE SET
       contador = CASE
         WHEN limites_tentativas.janela_inicio < now() - ($2 || ' seconds')::interval
         THEN 1 ELSE limites_tentativas.contador + 1 END,
       janela_inicio = CASE
         WHEN limites_tentativas.janela_inicio < now() - ($2 || ' seconds')::interval
         THEN now() ELSE limites_tentativas.janela_inicio END,
       bloqueado_ate = CASE
         WHEN (CASE
           WHEN limites_tentativas.janela_inicio < now() - ($2 || ' seconds')::interval
           THEN 1 ELSE limites_tentativas.contador + 1 END) >= $3
         THEN now() + ($4 || ' seconds')::interval
         ELSE limites_tentativas.bloqueado_ate END,
       atualizado_em = now()
     RETURNING contador, bloqueado_ate`,
    [chave, segundosJanela, limite, segundosBloqueio]
  );
  return rows[0];
}

export async function limparFalhas(chave) {
  await consultar("DELETE FROM limites_tentativas WHERE chave = $1", [chave]);
}

export function chavesLogin(email, ip) {
  return {
    conta: `login:conta:${String(email).toLowerCase()}`,
    ip: `login:ip:${ip ?? "desconhecido"}`,
  };
}

export async function podeTentarLogin(email, ip) {
  const chaves = chavesLogin(email, ip);
  const bloqueioConta = await verificarBloqueio(chaves.conta);
  const bloqueioIp = await verificarBloqueio(chaves.ip);
  const restante = Math.max(bloqueioConta, bloqueioIp);
  return { permitido: restante === 0, restante };
}

export async function registrarFalhaLogin(email, ip) {
  const chaves = chavesLogin(email, ip);
  await registrarFalha(chaves.conta, {
    limite: config.limites.tentativasLoginPorConta,
    janelaMs: config.limites.janelaLoginMs,
    bloqueioMs: config.limites.bloqueioLoginMs,
  });
  await registrarFalha(chaves.ip, {
    limite: config.limites.tentativasLoginPorIp,
    janelaMs: config.limites.janelaLoginMs,
    bloqueioMs: config.limites.bloqueioLoginMs,
  });
}

export async function limparFalhasLogin(email, ip) {
  const chaves = chavesLogin(email, ip);
  await limparFalhas(chaves.conta);
  await limparFalhas(chaves.ip);
}

// Teto global suave por conta. A chave e o hash do e-mail normalizado, de modo
// que o banco nao guarda o endereco em claro e a contagem vale para todos os
// IPs (login distribuido). Diferente de `registrarFalha`, nunca define
// `bloqueado_ate`: apenas informa quantas tentativas houve na janela.
export function chaveLoginGlobal(email) {
  return `login:global:${sha256(String(email).toLowerCase())}`;
}

export async function registrarTentativaLoginGlobal(email) {
  const segundos = Math.max(1, Math.round(config.limites.janelaLoginGlobalMs / 1000));
  const { rows } = await consultar(
    `INSERT INTO limites_tentativas (chave, contador, janela_inicio)
     VALUES ($1, 1, now())
     ON CONFLICT (chave) DO UPDATE SET
       contador = CASE
         WHEN limites_tentativas.janela_inicio < now() - ($2 || ' seconds')::interval
         THEN 1 ELSE limites_tentativas.contador + 1 END,
       janela_inicio = CASE
         WHEN limites_tentativas.janela_inicio < now() - ($2 || ' seconds')::interval
         THEN now() ELSE limites_tentativas.janela_inicio END,
       atualizado_em = now()
     RETURNING contador`,
    [chaveLoginGlobal(email), segundos]
  );
  return Number(rows[0]?.contador ?? 1);
}

// Atraso progressivo e limitado: zero ate o limiar; depois cresce em passos
// lineares ate o teto. Calculo puro (sem I/O) para ser testavel.
export function atrasoProgressivoLogin(
  contador,
  {
    apartirDe = config.limites.loginTentativasGlobais,
    passoMs = config.limites.loginAtrasoPassoMs,
    maxMs = config.limites.loginAtrasoMaxMs,
  } = {}
) {
  const excedente = Number(contador) - apartirDe;
  if (!Number.isFinite(excedente) || excedente <= 0) return 0;
  return Math.min(Math.floor(excedente) * passoMs, maxMs);
}

export async function aplicarAtrasoLogin(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return 0;
  await new Promise((resolver) => setTimeout(resolver, ms));
  return ms;
}

// Limites genericos por rota, persistidos no PostgreSQL (mesma tabela dos
// limites de login). `limite` e a contagem que dispara o bloqueio.
export const LIMITES_ROTAS = Object.freeze({
  cadastro: Object.freeze({ limite: 10, janelaMs: 15 * 60 * 1000, bloqueioMs: 15 * 60 * 1000 }),
  login: Object.freeze({ limite: 20, janelaMs: 15 * 60 * 1000, bloqueioMs: 15 * 60 * 1000 }),
  senha: Object.freeze({ limite: 10, janelaMs: 15 * 60 * 1000, bloqueioMs: 15 * 60 * 1000 }),
  verificacaoEmail: Object.freeze({
    limite: 20,
    janelaMs: 15 * 60 * 1000,
    bloqueioMs: 15 * 60 * 1000,
  }),
  checkout: Object.freeze({ limite: 30, janelaMs: 60 * 1000, bloqueioMs: 60 * 1000 }),
  webhooks: Object.freeze({ limite: 60, janelaMs: 60 * 1000, bloqueioMs: 60 * 1000 }),
});

// Consome uma unidade da janela. Devolve { permitido, restante }.
export async function consumirLimite(chave, { limite, janelaMs, bloqueioMs }) {
  const bloqueio = await verificarBloqueio(chave);
  if (bloqueio > 0) return { permitido: false, restante: bloqueio };

  const linha = await registrarFalha(chave, { limite, janelaMs, bloqueioMs });
  if (linha?.bloqueado_ate) {
    const restante = new Date(linha.bloqueado_ate).getTime() - Date.now();
    return { permitido: false, restante: Math.max(restante, 0) };
  }
  return { permitido: true, restante: 0 };
}

// Middleware de limite por IP. Cada rota tem sua propria chave, de modo que
// um limite estourado em uma rota nao bloqueia as demais.
export function criarLimitador(nome, opcoes = LIMITES_ROTAS[nome]) {
  if (!opcoes) throw new Error(`Limitador de rota desconhecido: ${nome}`);

  return async function limitador(req, res, next) {
    try {
      const chave = `rota:${nome}:${req.ip ?? "desconhecido"}`;
      const estado = await consumirLimite(chave, opcoes);
      if (!estado.permitido) {
        res.set("Retry-After", String(Math.max(1, Math.ceil(estado.restante / 1000))));
        return res.status(429).json({
          erro: {
            codigo: "limite_requisicoes",
            mensagem: "Muitas requisicoes. Tente novamente em instantes.",
          },
        });
      }
      return next();
    } catch (erro) {
      return next(erro);
    }
  };
}

// Limitador generico em memoria, por processo. Serve como primeira barreira;
// os limites de login sao persistidos no PostgreSQL e valem entre processos.
const janelas = new Map();

export function limitarRequisicoes(req, res, next) {
  const agora = Date.now();
  const chave = req.ip ?? "desconhecido";
  const janela = janelas.get(chave);
  const limite = config.limites.requisicoesPorMinuto;

  if (!janela || agora - janela.inicio >= 60_000) {
    janelas.set(chave, { inicio: agora, contador: 1 });
    return next();
  }

  janela.contador += 1;
  if (janela.contador > limite) {
    res.set("Retry-After", "60");
    return res.status(429).json({
      erro: { codigo: "limite_requisicoes", mensagem: "Muitas requisicoes. Tente novamente em instantes." },
    });
  }
  return next();
}

setInterval(() => {
  const agora = Date.now();
  for (const [chave, janela] of janelas) {
    if (agora - janela.inicio >= 60_000) janelas.delete(chave);
  }
}, 60_000).unref();
