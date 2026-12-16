import { Hono } from "hono";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import { argon2id } from "@noble/hashes/argon2.js";

const app = new Hono();
const COOKIE_SESSAO = "ciclo_sessao";
const COOKIE_CSRF = "ciclo_csrf";
const ARGON_OPTS = { t: 2, m: 19456, p: 1, dkLen: 32 };
const ABERTAS = ["pending_checkout", "active", "past_due", "cancel_scheduled"];
const SITUACOES_ASSINATURA = new Set(["pending_checkout", "active", "past_due", "cancel_scheduled", "canceled", "expired"]);
const SITUACOES_PAGAMENTO = new Set(["pending", "confirmed", "overdue", "failed", "canceled", "refunded"]);

function uuid() { return crypto.randomUUID(); }
function agora() { return new Date().toISOString(); }
function isoData(data = new Date()) { return data.toISOString().slice(0, 10); }
function textBytes(texto) { return new TextEncoder().encode(String(texto)); }

function base64(bytes) {
  let texto = "";
  for (const byte of bytes) texto += String.fromCharCode(byte);
  return btoa(texto).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64Decode(texto) {
  const pad = String(texto).replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(pad + "=".repeat((4 - (pad.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

async function sha256(texto) {
  const digest = await crypto.subtle.digest("SHA-256", textBytes(texto));
  return base64(new Uint8Array(digest));
}

async function hmacSha256(segredo, valor) {
  const chave = await crypto.subtle.importKey(
    "raw",
    textBytes(segredo),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  return Array.from(new Uint8Array(await crypto.subtle.sign("HMAC", chave, textBytes(valor))))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function hmacSha1(secreto, dados) {
  const chave = await crypto.subtle.importKey(
    "raw",
    secreto,
    { name: "HMAC", hash: "SHA-1" },
    false,
    ["sign"]
  );
  return new Uint8Array(await crypto.subtle.sign("HMAC", chave, dados));
}

async function gerarToken(bytes = 32) {
  return base64(crypto.getRandomValues(new Uint8Array(bytes)));
}

async function hashSenha(senha) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = argon2id(textBytes(senha), salt, ARGON_OPTS);
  return `$argon2id$v=19$m=${ARGON_OPTS.m},t=${ARGON_OPTS.t},p=${ARGON_OPTS.p}$${base64(salt)}$${base64(hash)}`;
}

async function verificarSenha(hash, senha) {
  try {
    const partes = String(hash).split("$");
    if (partes.length !== 6 || partes[1] !== "argon2id") return false;
    const parametros = Object.fromEntries(partes[3].split(",").map((p) => p.split("=")));
    const salt = base64Decode(partes[4]);
    const esperado = base64Decode(partes[5]);
    const calculado = argon2id(textBytes(senha), salt, {
      t: Number(parametros.t),
      m: Number(parametros.m),
      p: Number(parametros.p),
      dkLen: esperado.length,
    });
    let diferenca = calculado.length ^ esperado.length;
    for (let i = 0; i < Math.max(calculado.length, esperado.length); i += 1) {
      diferenca |= (calculado[i] ?? 0) ^ (esperado[i] ?? 0);
    }
    return diferenca === 0;
  } catch {
    return false;
  }
}

function base32Decode(entrada) {
  const alfabeto = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = 0;
  let valor = 0;
  const saida = [];
  for (const caractere of String(entrada).toUpperCase().replace(/[^A-Z2-7]/g, "")) {
    valor = (valor << 5) | alfabeto.indexOf(caractere);
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      saida.push((valor >>> bits) & 0xff);
    }
  }
  return Uint8Array.from(saida);
}

async function totp(secreto, passo) {
  const chave = base32Decode(secreto);
  const dados = new Uint8Array(8);
  new DataView(dados.buffer).setBigUint64(0, BigInt(passo));
  const digest = await hmacSha1(chave, dados);
  const offset = digest[digest.length - 1] & 0x0f;
  const codigo =
    (((digest[offset] & 0x7f) << 24) |
      (digest[offset + 1] << 16) |
      (digest[offset + 2] << 8) |
      digest[offset + 3]) % 1_000_000;
  return String(codigo).padStart(6, "0");
}

async function verificarTotp(secreto, codigo) {
  const limpo = String(codigo ?? "").replace(/\s/g, "");
  if (!/^\d{6}$/.test(limpo)) return null;
  const atual = Math.floor(Date.now() / 30000);
  for (let delta = -1; delta <= 1; delta += 1) {
    const passo = atual + delta;
    if (await totp(secreto, passo) === limpo) return passo;
  }
  return null;
}

function erro(c, status, codigo, mensagem, campos) {
  const corpo = { erro: { codigo, mensagem } };
  if (campos) corpo.erro.campos = campos;
  return c.json(corpo, status);
}

function erroValidacao(c, mensagem = "Dados invalidos.", campos = {}) {
  return erro(c, 422, "validacao", mensagem, campos);
}

function origemPermitida(c) {
  const origem = c.req.header("Origin");
  if (!origem) return true;
  const appUrl = (c.env.APP_URL || "http://localhost:8787").replace(/\/+$/, "");
  if (c.env.NODE_ENV === "production") return origem === appUrl;
  try {
    const recebido = new URL(origem);
    const configurado = new URL(appUrl);
    return recebido.port === configurado.port &&
      ["localhost", "127.0.0.1", "::1"].includes(recebido.hostname);
  } catch {
    return false;
  }
}

function ip(c) {
  if (!c?.req) return "sistema";
  return c.req.header("CF-Connecting-IP") || c.req.header("X-Forwarded-For")?.split(",")[0]?.trim() || "desconhecido";
}

async function auditar(c, dados) {
  await c.env.DB.prepare(
    `INSERT INTO auditoria (ator_usuario_id,ator_papel,acao,entidade_tipo,entidade_id,metadados,ip)
     VALUES (?,?,?,?,?,?,?)`
  ).bind(
    dados.atorUsuarioId ?? null,
    dados.atorPapel ?? null,
    dados.acao,
    dados.entidadeTipo,
    dados.entidadeId ?? null,
    JSON.stringify(dados.metadados ?? {}),
    dados.ip ?? ip(c)
  ).run();
}

async function carregarSessao(c) {
  const token = getCookie(c, COOKIE_SESSAO);
  if (!token) return null;
  const tokenHash = await sha256(token);
  const linha = await c.env.DB.prepare(
    `SELECT s.id sessao_id,s.csrf_token,s.mfa_verificado,
            u.id,u.email,u.papel,u.email_verificado_em,u.mfa_habilitado,u.desativado_em,u.trocar_senha
     FROM sessoes s JOIN usuarios u ON u.id=s.usuario_id
     WHERE s.token_hash=? AND s.revogada_em IS NULL AND s.expira_em>?`
  ).bind(tokenHash, agora()).first();
  if (!linha || linha.desativado_em) return null;
  c.usuario = {
    id: linha.id,
    email: linha.email,
    papel: linha.papel,
    email_verificado: Boolean(linha.email_verificado_em),
    mfa_habilitado: Boolean(linha.mfa_habilitado),
    trocar_senha: Boolean(linha.trocar_senha),
  };
  c.sessao = {
    id: linha.sessao_id,
    csrfToken: linha.csrf_token,
    mfaVerificado: Boolean(linha.mfa_verificado),
  };
  await c.env.DB.prepare("UPDATE sessoes SET vista_em=? WHERE id=?")
    .bind(agora(), linha.sessao_id).run();
  return c.usuario;
}

async function exigirSessao(c, next) {
  if (!(await carregarSessao(c))) return erro(c, 401, "nao_autenticado", "Sessao invalida.");
  const rota = new URL(c.req.url).pathname;
  if (!c.sessao.mfaVerificado && !["/api/auth/mfa", "/api/auth/logout", "/api/auth/me"].includes(rota)) {
    return erro(c, 403, "mfa_pendente", "Conclua a verificacao em duas etapas.");
  }
  await next();
}

async function exigirPapel(c, next, ...papeis) {
  if (!(await carregarSessao(c))) return erro(c, 401, "nao_autenticado", "Sessao invalida.");
  if (!papeis.includes(c.usuario.papel)) return erro(c, 403, "proibido", "Acesso negado.");
  await next();
}

async function protegerCsrf(c, next) {
  if (["GET", "HEAD", "OPTIONS"].includes(c.req.method)) return next();
  if (!c.sessao) return next();
  const enviado = c.req.header("X-CSRF-Token");
  if (!enviado || enviado.length !== c.sessao.csrfToken.length) {
    return erro(c, 403, "csrf_invalido", "Token CSRF ausente ou invalido.");
  }
  let diferente = 0;
  for (let i = 0; i < enviado.length; i += 1) {
    diferente |= enviado.charCodeAt(i) ^ c.sessao.csrfToken.charCodeAt(i);
  }
  if (diferente !== 0) return erro(c, 403, "csrf_invalido", "Token CSRF ausente ou invalido.");
  await next();
}

async function definirSessao(c, usuario, mfaVerificado) {
  const token = await gerarToken();
  const csrf = await gerarToken(24);
  const tokenHash = await sha256(token);
  const sessaoId = uuid();
  const expira = new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString();
  await c.env.DB.batch([
    c.env.DB.prepare(
      "INSERT INTO sessoes (id,usuario_id,token_hash,csrf_token,mfa_verificado,ip,user_agent,expira_em) VALUES (?,?,?,?,?,?,?,?)"
    ).bind(sessaoId, usuario.id, tokenHash, csrf, mfaVerificado ? 1 : 0, ip(c), c.req.header("User-Agent")?.slice(0, 300) || "", expira),
    c.env.DB.prepare(
      "UPDATE sessoes SET revogada_em=? WHERE usuario_id=? AND revogada_em IS NULL AND id<>?"
    ).bind(agora(), usuario.id, sessaoId),
  ]);
  setCookie(c, COOKIE_SESSAO, token, {
    httpOnly: true,
    secure: c.env.NODE_ENV === "production",
    sameSite: "Strict",
    path: "/",
    maxAge: 28800,
  });
  setCookie(c, COOKIE_CSRF, csrf, {
    httpOnly: false,
    secure: c.env.NODE_ENV === "production",
    sameSite: "Strict",
    path: "/",
    maxAge: 28800,
  });
  return { token, csrf, expiraEm: expira };
}

function limparSessaoCookies(c) {
  deleteCookie(c, COOKIE_SESSAO, { path: "/" });
  deleteCookie(c, COOKIE_CSRF, { path: "/" });
}

async function verificarBloqueio(c, chave) {
  const linha = await c.env.DB.prepare(
    "SELECT bloqueado_ate FROM limites_tentativas WHERE chave=?"
  ).bind(chave).first();
  if (!linha?.bloqueado_ate) return 0;
  const restante = new Date(linha.bloqueado_ate).getTime() - Date.now();
  return restante > 0 ? restante : 0;
}

async function registrarFalha(c, chave, limite, janelaMs, bloqueioMs) {
  const atual = await c.env.DB.prepare(
    "SELECT contador,janela_inicio,bloqueado_ate FROM limites_tentativas WHERE chave=?"
  ).bind(chave).first();
  const janelaAtiva = atual && new Date(atual.janela_inicio).getTime() > Date.now() - janelaMs;
  const contador = janelaAtiva ? Number(atual.contador || 0) + 1 : 1;
  const bloqueado = contador >= limite
    ? new Date(Date.now() + bloqueioMs).toISOString()
    : atual?.bloqueado_ate ?? null;
  await c.env.DB.prepare(
    `INSERT INTO limites_tentativas (chave,contador,janela_inicio,bloqueado_ate,atualizado_em)
     VALUES (?,?,?,?,?)
     ON CONFLICT(chave) DO UPDATE SET
       contador=excluded.contador,janela_inicio=excluded.janela_inicio,
       bloqueado_ate=excluded.bloqueado_ate,atualizado_em=excluded.atualizado_em`
  ).bind(chave, contador, janelaAtiva ? atual.janela_inicio : agora(), bloqueado, agora()).run();
  return { contador, bloqueado: bloqueado ? new Date(bloqueado).getTime() - Date.now() : 0 };
}

async function limparFalha(c, chave) {
  await c.env.DB.prepare("DELETE FROM limites_tentativas WHERE chave=?").bind(chave).run();
}

async function registrarTentativaLoginGlobal(c, email) {
  const chave = `login:global:${await sha256(email.toLowerCase())}`;
  const janelaMs = 60 * 60 * 1000;
  const atual = await c.env.DB.prepare(
    "SELECT contador,janela_inicio FROM limites_tentativas WHERE chave=?"
  ).bind(chave).first();
  const ativa = atual && new Date(atual.janela_inicio).getTime() > Date.now() - janelaMs;
  const contador = ativa ? Number(atual.contador || 0) + 1 : 1;
  await c.env.DB.prepare(
    `INSERT INTO limites_tentativas (chave,contador,janela_inicio,atualizado_em)
     VALUES (?,?,?,?)
     ON CONFLICT(chave) DO UPDATE SET
       contador=excluded.contador,janela_inicio=excluded.janela_inicio,
       atualizado_em=excluded.atualizado_em`
  ).bind(chave, contador, ativa ? atual.janela_inicio : agora(), agora()).run();
  return contador;
}

async function aplicarAtrasoLogin(contador) {
  const excedente = contador - 10;
  if (excedente <= 0) return 0;
  const atraso = Math.min(excedente * 200, 2000);
  await new Promise((resolver) => setTimeout(resolver, atraso));
  return atraso;
}

async function limitarRota(c, nome, limite = 240, janelaMs = 60000, bloqueioMs = 60000) {
  const chave = `rota:${nome}:${ip(c)}`;
  const bloqueio = await verificarBloqueio(c, chave);
  if (bloqueio > 0) return erro(c, 429, "limite_requisicoes", "Muitas requisicoes. Tente novamente.");
  await registrarFalha(c, chave, limite, janelaMs, bloqueioMs);
  return null;
}

function emailValido(valor) {
  return typeof valor === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(valor.trim());
}

function senhaValida(valor) {
  return typeof valor === "string" && valor.length >= 12 && valor.length <= 128 &&
    /[A-Za-z]/.test(valor) && /\d/.test(valor);
}

function nomeValido(valor) {
  return typeof valor === "string" && valor.trim().length >= 3 && valor.trim().length <= 120;
}

function adicionaPeriodo(referencia, periodicidade) {
  const data = new Date(referencia);
  if (periodicidade === "anual") {
    data.setUTCFullYear(data.getUTCFullYear() + 1);
  } else {
    const dia = data.getUTCDate();
    data.setUTCDate(1);
    data.setUTCMonth(data.getUTCMonth() + 1);
    const ultimo = new Date(Date.UTC(data.getUTCFullYear(), data.getUTCMonth() + 1, 0)).getUTCDate();
    data.setUTCDate(Math.min(dia, ultimo));
  }
  return data.toISOString();
}

function mascararDocumento(documento) {
  const limpo = String(documento || "").replace(/\D/g, "");
  if (!limpo) return null;
  return `${limpo.slice(0, 3)}***${limpo.slice(-2)}`;
}

function paginacao(c) {
  const limiteBruto = Number(c.req.query("limite") ?? 50);
  const deslocamentoBruto = Number(c.req.query("deslocamento") ?? 0);
  const limite = Number.isInteger(limiteBruto)
    ? Math.min(Math.max(limiteBruto, 1), 100)
    : 50;
  const deslocamento = Number.isInteger(deslocamentoBruto)
    ? Math.max(deslocamentoBruto, 0)
    : 0;
  return { limite, deslocamento };
}

async function consultarIdempotencia(c, usuarioId, corpo) {
  const chave = c.req.header("Idempotency-Key")?.trim().slice(0, 100);
  if (!chave || !usuarioId) return null;
  const metodo = c.req.method;
  const caminho = new URL(c.req.url).pathname;
  const hash = await sha256(typeof corpo === "string" ? corpo : JSON.stringify(corpo ?? {}));
  const registro = await c.env.DB.prepare(
    `SELECT resposta_status,resposta_corpo
     FROM chaves_idempotencia
     WHERE usuario_id=? AND chave=? AND metodo=? AND caminho=? AND hash_requisicao=?`
  ).bind(usuarioId, chave, metodo, caminho, hash).first();
  if (!registro) return { chave, metodo, caminho, hash };
  let resposta;
  try { resposta = JSON.parse(registro.resposta_corpo); } catch { resposta = null; }
  return { existente: true, status: registro.resposta_status, resposta };
}

async function salvarIdempotencia(c, contexto, status, resposta) {
  if (!contexto?.chave) return;
  await c.env.DB.prepare(
    `INSERT INTO chaves_idempotencia
     (usuario_id,chave,metodo,caminho,hash_requisicao,resposta_status,resposta_corpo)
     VALUES (?,?,?,?,?,?,?)
     ON CONFLICT(usuario_id,chave) DO NOTHING`
  ).bind(contexto.usuarioId, contexto.chave, contexto.metodo, contexto.caminho,
    contexto.hash, status, JSON.stringify(resposta)).run();
}

app.use("*", async (c, next) => {
  c.header("X-Content-Type-Options", "nosniff");
  c.header("X-Frame-Options", "DENY");
  c.header("Referrer-Policy", "no-referrer");
  c.header("Permissions-Policy", "geolocation=(), microphone=(), camera=()");
  c.header("Content-Security-Policy",
    "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'");
  c.header("Cache-Control", "no-store");
  if (!origemPermitida(c)) return erro(c, 403, "origem_invalida", "Origem nao permitida.");
  await next();
});

app.get("/api/health", async (c) => {
  try {
    await c.env.DB.prepare("SELECT 1").first();
    return c.json({ status: "ok", banco: "ok" });
  } catch {
    return c.json({ status: "degradado", banco: "indisponivel" }, 503);
  }
});

async function body(c) {
  try { return await c.req.json(); } catch { return null; }
}

app.post("/api/auth/registrar", async (c) => {
  const limite = await limitarRota(c, "cadastro", 10, 15 * 60 * 1000, 15 * 60 * 1000);
  if (limite) return limite;
  const dados = await body(c);
  const email = String(dados?.email ?? "").trim().toLowerCase();
  const senha = dados?.senha;
  const nome = String(dados?.nome_completo ?? "").trim();
  const telefone = dados?.telefone ? String(dados.telefone).trim().slice(0, 30) : null;
  const campos = {};
  if (!emailValido(email)) campos.email = "formato invalido";
  if (!senhaValida(senha)) campos.senha = "deve ter 12 a 128 caracteres, letra e numero";
  if (!nomeValido(nome)) campos.nome_completo = "minimo 3 caracteres";
  if (Object.keys(campos).length) return erroValidacao(c, "Dados invalidos.", campos);
  const existente = await c.env.DB.prepare(
    "SELECT id FROM usuarios WHERE lower(email)=lower(?)"
  ).bind(email).first();
  if (existente) return erro(c, 409, "conflito", "Este e-mail ja possui cadastro.");

  const usuarioId = uuid();
  const clienteId = uuid();
  const hash = await hashSenha(senha);
  const token = await gerarToken();
  const tokenHash = await sha256(token);
  const tokenId = uuid();
  await c.env.DB.batch([
    c.env.DB.prepare("INSERT INTO usuarios (id,email,senha_hash,papel) VALUES (?,?,?,?)")
      .bind(usuarioId, email, hash, "cliente"),
    c.env.DB.prepare("INSERT INTO clientes (id,usuario_id,nome_completo,telefone) VALUES (?,?,?,?)")
      .bind(clienteId, usuarioId, nome, telefone),
    c.env.DB.prepare(
      "INSERT INTO tokens_autenticacao (id,usuario_id,finalidade,token_hash,expira_em) VALUES (?,?,?,?,?)"
    ).bind(tokenId, usuarioId, "verificar_email", tokenHash, new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()),
    c.env.DB.prepare(
      "INSERT INTO mail_outbox (id,para_email,assunto,texto,link) VALUES (?,?,?,?,?)"
    ).bind(uuid(), email, "Confirme seu e-mail no CICLO", "Use o link para verificar a conta.",
      `${(c.env.APP_URL || "http://localhost:8787").replace(/\/+$/, "")}/verificar-email?token=${token}`),
  ]);
  await auditar(c, {
    atorUsuarioId: usuarioId,
    atorPapel: "cliente",
    acao: "auth.conta.criada",
    entidadeTipo: "usuario",
    entidadeId: usuarioId,
    metadados: { email },
  });
  const usuario = await c.env.DB.prepare(
    "SELECT id,email,papel,email_verificado_em,mfa_habilitado,trocar_senha FROM usuarios WHERE id=?"
  ).bind(usuarioId).first();
  const sessaoCriada = await definirSessao(c, usuario, true);
  return c.json({
    usuario: {
      id: usuario.id,
      email: usuario.email,
      papel: usuario.papel,
      email_verificado: false,
      mfa_habilitado: false,
      trocar_senha: false,
    },
    cliente: { id: clienteId, nome_completo: nome, telefone, situacao: "ativo" },
    email_verificacao_pendente: true,
    csrf_token: sessaoCriada.csrf,
  }, 201);
});

app.post("/api/auth/login", async (c) => {
  const dados = await body(c);
  const email = String(dados?.email ?? "").trim();
  const senha = typeof dados?.senha === "string" ? dados.senha : "";
  if (!emailValido(email)) return erroValidacao(c, "Dados invalidos.", { email: "formato invalido" });
  const tentativasGlobais = await registrarTentativaLoginGlobal(c, email);
  await aplicarAtrasoLogin(tentativasGlobais);
  const chaveConta = `login:conta:${email.toLowerCase()}`;
  const chaveIp = `login:ip:${ip(c)}`;
  const bloqueioConta = await verificarBloqueio(c, chaveConta);
  const bloqueioIp = await verificarBloqueio(c, chaveIp);
  const restante = Math.max(bloqueioConta, bloqueioIp);
  if (restante > 0) {
    c.header("Retry-After", String(Math.max(1, Math.ceil(restante / 1000))));
    return erro(c, 429, "limite_requisicoes", "Muitas tentativas. Aguarde alguns minutos.");
  }
  const usuario = await c.env.DB.prepare(
    "SELECT * FROM usuarios WHERE lower(email)=lower(?)"
  ).bind(email).first();
  const senhaConfere = usuario ? await verificarSenha(usuario.senha_hash, senha) : false;
  if (!usuario || usuario.desativado_em || !senhaConfere) {
    const falhaConta = await registrarFalha(c, chaveConta, 5, 15 * 60 * 1000, 15 * 60 * 1000);
    const falhaIp = await registrarFalha(c, chaveIp, 20, 15 * 60 * 1000, 15 * 60 * 1000);
    await auditar(c, {
      atorPapel: null,
      acao: "auth.login.falhou",
      entidadeTipo: "usuario",
      metadados: { email },
    });
    if (falhaConta.contador >= 5 || falhaIp.contador >= 20) {
      c.header("Retry-After", "900");
      return erro(c, 429, "limite_requisicoes", "Muitas tentativas. Aguarde alguns minutos.");
    }
    return erro(c, 401, "credenciais_invalidas", "E-mail ou senha invalidos.");
  }
  await limparFalha(c, chaveConta);
  await limparFalha(c, chaveIp);

  const mfaPendente = usuario.papel === "admin" && Boolean(usuario.mfa_habilitado);
  const sessaoCriada = await definirSessao(c, usuario, !mfaPendente);
  await auditar(c, {
    atorUsuarioId: usuario.id,
    atorPapel: usuario.papel,
    acao: "auth.login",
    entidadeTipo: "usuario",
    entidadeId: usuario.id,
    metadados: { mfa_pendente: mfaPendente },
  });
  return c.json({
    usuario: {
      id: usuario.id,
      email: usuario.email,
      papel: usuario.papel,
      email_verificado: Boolean(usuario.email_verificado_em),
      mfa_habilitado: Boolean(usuario.mfa_habilitado),
      trocar_senha: Boolean(usuario.trocar_senha),
    },
    mfa_requerido: mfaPendente,
    csrf_token: sessaoCriada.csrf,
  });
});

app.post("/api/auth/mfa", exigirSessao, protegerCsrf, async (c) => {
  if (!c.usuario || c.sessao.mfaVerificado) return erro(c, 403, "proibido", "MFA nao esta pendente.");
  const dados = await body(c);
  const codigo = String(dados?.codigo ?? "").replace(/\D/g, "");
  if (!/^\d{6}$/.test(codigo)) return erroValidacao(c, "Codigo invalido.", { codigo: "seis digitos" });
  const usuario = await c.env.DB.prepare(
    "SELECT * FROM usuarios WHERE id=? AND mfa_habilitado=1 AND desativado_em IS NULL"
  ).bind(c.usuario.id).first();
  if (!usuario?.mfa_segredo) return erro(c, 422, "mfa_indisponivel", "MFA nao esta habilitado.");

  const chaveUsuario = `mfa:usuario:${usuario.id}`;
  const chaveIp = `mfa:ip:${ip(c)}`;
  const bloqueioUsuario = await verificarBloqueio(c, chaveUsuario);
  const bloqueioIp = await verificarBloqueio(c, chaveIp);
  const restante = Math.max(bloqueioUsuario, bloqueioIp);
  if (restante > 0) {
    c.header("Retry-After", String(Math.max(1, Math.ceil(restante / 1000))));
    return erro(c, 429, "mfa_bloqueado", "Muitas tentativas de verificacao.");
  }
  const reservaUsuario = await registrarFalha(c, chaveUsuario, 5, 15 * 60 * 1000, 15 * 60 * 1000);
  const reservaIp = await registrarFalha(c, chaveIp, 20, 15 * 60 * 1000, 15 * 60 * 1000);
  if (reservaUsuario.contador >= 5 || reservaIp.contador >= 20) {
    c.header("Retry-After", "900");
    return erro(c, 429, "mfa_bloqueado", "Muitas tentativas de verificacao.");
  }
  const passo = await verificarTotp(usuario.mfa_segredo, codigo);
  if (passo === null) return erro(c, 403, "proibido", "Codigo de verificacao invalido.");
  if (usuario.mfa_ultimo_passo !== null && passo <= usuario.mfa_ultimo_passo) {
    return erro(c, 403, "proibido", "Codigo invalido ou ja utilizado.");
  }
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE usuarios SET mfa_ultimo_passo=? WHERE id=?")
      .bind(passo, usuario.id),
    c.env.DB.prepare("UPDATE sessoes SET mfa_verificado=1 WHERE id=?")
      .bind(c.sessao.id),
  ]);
  await limparFalha(c, chaveUsuario);
  await limparFalha(c, chaveIp);
  await auditar(c, {
    atorUsuarioId: usuario.id,
    atorPapel: usuario.papel,
    acao: "auth.mfa.concluido",
    entidadeTipo: "usuario",
    entidadeId: usuario.id,
  });
  return c.json({ ok: true });
});

app.post("/api/auth/logout", exigirSessao, protegerCsrf, async (c) => {
  await c.env.DB.prepare(
    "UPDATE sessoes SET revogada_em=? WHERE id=? AND usuario_id=?"
  ).bind(agora(), c.sessao.id, c.usuario.id).run();
  await auditar(c, {
    atorUsuarioId: c.usuario.id,
    atorPapel: c.usuario.papel,
    acao: "auth.logout",
    entidadeTipo: "sessao",
    entidadeId: c.sessao.id,
  });
  limparSessaoCookies(c);
  return c.body(null, 204);
});

app.get("/api/auth/me", exigirSessao, async (c) => {
  const usuario = c.usuario;
  if (usuario.papel === "cliente") {
    const cliente = await c.env.DB.prepare(
      "SELECT id,nome_completo,documento,telefone,situacao,criado_em,atualizado_em FROM clientes WHERE usuario_id=?"
    ).bind(usuario.id).first();
    return c.json({
      usuario,
      cliente: cliente ? {
        ...cliente,
        documento: cliente.documento,
      } : null,
    });
  }
  return c.json({ usuario });
});

app.post("/api/auth/email/verificar", async (c) => {
  const limite = await limitarRota(c, "verificacao-email", 20, 15 * 60 * 1000, 15 * 60 * 1000);
  if (limite) return limite;
  const dados = await body(c);
  const token = typeof dados?.token === "string" ? dados.token : "";
  if (token.length < 20) return erroValidacao(c, "Link invalido.", { token: "invalido" });
  const tokenHash = await sha256(token);
  const registro = await c.env.DB.prepare(
    `SELECT t.id,t.usuario_id,u.papel
     FROM tokens_autenticacao t JOIN usuarios u ON u.id=t.usuario_id
     WHERE t.token_hash=? AND t.finalidade='verificar_email'
       AND t.usado_em IS NULL AND t.expira_em>? AND u.desativado_em IS NULL`
  ).bind(tokenHash, agora()).first();
  if (!registro) return erroValidacao(c, "Link de verificacao invalido ou expirado.", { token: "invalido" });
  await c.env.DB.batch([
    c.env.DB.prepare(
      "UPDATE tokens_autenticacao SET usado_em=? WHERE id=? AND usado_em IS NULL"
    ).bind(agora(), registro.id),
    c.env.DB.prepare(
      "UPDATE usuarios SET email_verificado_em=COALESCE(email_verificado_em,?) WHERE id=?"
    ).bind(agora(), registro.usuario_id),
  ]);
  await auditar(c, {
    atorUsuarioId: registro.usuario_id,
    atorPapel: registro.papel,
    acao: "auth.email.verificado",
    entidadeTipo: "usuario",
    entidadeId: registro.usuario_id,
  });
  return c.json({ ok: true });
});

app.post("/api/auth/senha/solicitar", async (c) => {
  const limite = await limitarRota(c, "senha-solicitar", 10, 15 * 60 * 1000, 15 * 60 * 1000);
  if (limite) return limite;
  const dados = await body(c);
  const email = String(dados?.email ?? "").trim().toLowerCase();
  if (emailValido(email)) {
    const usuario = await c.env.DB.prepare(
      "SELECT id,email,papel FROM usuarios WHERE lower(email)=lower(?) AND desativado_em IS NULL"
    ).bind(email).first();
    if (usuario) {
      await c.env.DB.prepare(
        "UPDATE tokens_autenticacao SET usado_em=? WHERE usuario_id=? AND finalidade='redefinir_senha' AND usado_em IS NULL"
      ).bind(agora(), usuario.id).run();
      const token = await gerarToken();
      const tokenId = uuid();
      await c.env.DB.batch([
        c.env.DB.prepare(
          "INSERT INTO tokens_autenticacao (id,usuario_id,finalidade,token_hash,expira_em) VALUES (?,?,?,?,?)"
        ).bind(tokenId, usuario.id, "redefinir_senha", await sha256(token),
          new Date(Date.now() + 30 * 60 * 1000).toISOString()),
        c.env.DB.prepare(
          "INSERT INTO mail_outbox (id,para_email,assunto,texto,link) VALUES (?,?,?,?,?)"
        ).bind(uuid(), usuario.email, "Redefinicao de senha no CICLO",
          "Use o link para definir uma nova senha.",
          `${(c.env.APP_URL || "http://localhost:8787").replace(/\/+$/, "")}/redefinir-senha?token=${token}`),
      ]);
      await auditar(c, {
        atorUsuarioId: usuario.id,
        atorPapel: usuario.papel,
        acao: "auth.senha.redefinicao_solicitada",
        entidadeTipo: "usuario",
        entidadeId: usuario.id,
      });
    }
  }
  return c.json({ mensagem: "Se o e-mail estiver cadastrado, as instrucoes de redefinicao serao colocadas na fila de envio. Nesta demonstracao gratuita, o envio real de e-mail nao esta configurado." }, 202);
});

app.post("/api/auth/senha/redefinir", async (c) => {
  const limite = await limitarRota(c, "senha-redefinir", 10, 15 * 60 * 1000, 15 * 60 * 1000);
  if (limite) return limite;
  const dados = await body(c);
  const token = typeof dados?.token === "string" ? dados.token : "";
  const senha = dados?.senha;
  if (token.length < 20) return erroValidacao(c, "Link invalido.", { token: "invalido" });
  if (!senhaValida(senha)) return erroValidacao(c, "Senha invalida.", {
    senha: "deve ter 12 a 128 caracteres, letra e numero",
  });
  const tokenHash = await sha256(token);
  const registro = await c.env.DB.prepare(
    `SELECT t.id,t.usuario_id,u.papel
     FROM tokens_autenticacao t JOIN usuarios u ON u.id=t.usuario_id
     WHERE t.token_hash=? AND t.finalidade='redefinir_senha'
       AND t.usado_em IS NULL AND t.expira_em>? AND u.desativado_em IS NULL`
  ).bind(tokenHash, agora()).first();
  if (!registro) return erroValidacao(c, "Link invalido ou expirado.", { token: "invalido" });
  const hash = await hashSenha(senha);
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE tokens_autenticacao SET usado_em=? WHERE id=?")
      .bind(agora(), registro.id),
    c.env.DB.prepare("UPDATE usuarios SET senha_hash=?,trocar_senha=0 WHERE id=?")
      .bind(hash, registro.usuario_id),
    c.env.DB.prepare("UPDATE sessoes SET revogada_em=? WHERE usuario_id=? AND revogada_em IS NULL")
      .bind(agora(), registro.usuario_id),
  ]);
  await auditar(c, {
    atorUsuarioId: registro.usuario_id,
    atorPapel: registro.papel,
    acao: "auth.senha.redefinida",
    entidadeTipo: "usuario",
    entidadeId: registro.usuario_id,
  });
  return c.json({ ok: true });
});

app.post("/api/auth/dev/reenviar-verificacao", async (c) => {
  const limite = await limitarRota(c, "verificacao-email-reenvio", 20, 15 * 60 * 1000, 15 * 60 * 1000);
  if (limite) return limite;
  if (c.env.NODE_ENV === "production") {
    return c.notFound();
  }
  const dados = await body(c);
  const email = String(dados?.email ?? "").trim().toLowerCase();
  if (emailValido(email)) {
    const usuario = await c.env.DB.prepare(
      "SELECT id,email,papel,email_verificado_em FROM usuarios WHERE lower(email)=lower(?) AND desativado_em IS NULL"
    ).bind(email).first();
    if (usuario && !usuario.email_verificado_em) {
      await c.env.DB.prepare(
        "UPDATE tokens_autenticacao SET usado_em=? WHERE usuario_id=? AND finalidade='verificar_email' AND usado_em IS NULL"
      ).bind(agora(), usuario.id).run();
      const token = await gerarToken();
      await c.env.DB.batch([
        c.env.DB.prepare(
          "INSERT INTO tokens_autenticacao (id,usuario_id,finalidade,token_hash,expira_em) VALUES (?,?,?,?,?)"
        ).bind(uuid(), usuario.id, "verificar_email", await sha256(token),
          new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()),
        c.env.DB.prepare(
          "INSERT INTO mail_outbox (id,para_email,assunto,texto,link) VALUES (?,?,?,?,?)"
        ).bind(uuid(), usuario.email, "Confirme seu e-mail no CICLO",
          "Use o link para confirmar o e-mail.",
          `${(c.env.APP_URL || "http://localhost:8787").replace(/\/+$/, "")}/verificar-email?token=${token}`),
      ]);
    }
  }
  return c.json({ ok: true }, 202);
});

app.get("/api/clientes/me", async (c, next) => {
  if (!(await carregarSessao(c))) return erro(c, 401, "nao_autenticado", "Sessao invalida.");
  if (c.usuario.papel !== "cliente") return erro(c, 403, "proibido", "Acesso negado.");
  await next();
}, async (c) => {
  const cliente = await c.env.DB.prepare(
    "SELECT id,usuario_id,nome_completo,documento,telefone,situacao,criado_em,atualizado_em FROM clientes WHERE usuario_id=?"
  ).bind(c.usuario.id).first();
  if (!cliente) return erro(c, 404, "nao_encontrado", "Cadastro de cliente nao encontrado.");
  return c.json({ cliente });
});

app.patch("/api/clientes/me", async (c, next) => {
  if (!(await carregarSessao(c))) return erro(c, 401, "nao_autenticado", "Sessao invalida.");
  if (c.usuario.papel !== "cliente") return erro(c, 403, "proibido", "Acesso negado.");
  await next();
}, protegerCsrf, async (c) => {
  const dados = await body(c);
  const atual = await c.env.DB.prepare("SELECT * FROM clientes WHERE usuario_id=?").bind(c.usuario.id).first();
  if (!atual) return erro(c, 404, "nao_encontrado", "Cadastro de cliente nao encontrado.");
  const nome = dados?.nome_completo !== undefined ? String(dados.nome_completo).trim() : atual.nome_completo;
  const telefone = dados?.telefone !== undefined ? (dados.telefone === null ? null : String(dados.telefone).trim().slice(0, 30)) : atual.telefone;
  const documento = dados?.documento !== undefined ? (dados.documento === null ? null : String(dados.documento).trim().slice(0, 30)) : atual.documento;
  if (!nomeValido(nome)) return erroValidacao(c, "Dados invalidos.", { nome_completo: "minimo 3 caracteres" });
  await c.env.DB.batch([
    c.env.DB.prepare(
      "UPDATE clientes SET nome_completo=?,telefone=?,documento=?,atualizado_em=? WHERE id=?"
    ).bind(nome, telefone, documento, agora(), atual.id),
  ]);
  await auditar(c, {
    atorUsuarioId: c.usuario.id,
    atorPapel: "cliente",
    acao: "cliente.perfil.atualizado",
    entidadeTipo: "cliente",
    entidadeId: atual.id,
    metadados: { campos: Object.keys(dados || {}) },
  });
  const atualizado = await c.env.DB.prepare(
    "SELECT id,nome_completo,documento,telefone,situacao,atualizado_em FROM clientes WHERE id=?"
  ).bind(atual.id).first();
  return c.json({ cliente: atualizado });
});

app.get("/api/admin/clientes", async (c, next) => {
  if (!(await carregarSessao(c))) return erro(c, 401, "nao_autenticado", "Sessao invalida.");
  if (c.usuario.papel !== "admin") return erro(c, 403, "proibido", "Acesso negado.");
  await next();
}, async (c) => {
  const pagina = paginacao(c);
  const busca = c.req.query("busca")?.trim().slice(0, 100);
  const situacao = ["ativo", "inativo"].includes(c.req.query("situacao")) ? c.req.query("situacao") : null;
  let sql = `SELECT c.id,c.nome_completo,u.email,c.telefone,c.situacao,c.criado_em,
                    a.situacao assinatura_situacao,a.plano_nome
             FROM clientes c JOIN usuarios u ON u.id=c.usuario_id
             LEFT JOIN assinaturas a ON a.cliente_id=c.id
               AND a.situacao IN ('pending_checkout','active','past_due','cancel_scheduled')`;
  const binds = [];
  const filtros = [];
  if (busca) {
    filtros.push("(lower(c.nome_completo) LIKE lower(?) OR lower(u.email) LIKE lower(?))");
    binds.push(`%${busca}%`, `%${busca}%`);
  }
  if (situacao) {
    filtros.push("c.situacao=?");
    binds.push(situacao);
  }
  if (filtros.length) sql += ` WHERE ${filtros.join(" AND ")}`;
  sql += " ORDER BY c.criado_em DESC LIMIT ? OFFSET ?";
  binds.push(pagina.limite, pagina.deslocamento);
  let query = c.env.DB.prepare(sql);
  if (binds.length) query = query.bind(...binds);
  const { results } = await query.all();
  return c.json({ clientes: results });
});

app.get("/api/admin/clientes/:id", async (c, next) => {
  if (!(await carregarSessao(c))) return erro(c, 401, "nao_autenticado", "Sessao invalida.");
  if (c.usuario.papel !== "admin") return erro(c, 403, "proibido", "Acesso negado.");
  await next();
}, async (c) => {
  const cliente = await c.env.DB.prepare(
    `SELECT c.id,c.nome_completo,u.email,c.telefone,c.documento,c.situacao,c.criado_em,c.atualizado_em
     FROM clientes c JOIN usuarios u ON u.id=c.usuario_id WHERE c.id=?`
  ).bind(c.req.param("id")).first();
  if (!cliente) return erro(c, 404, "nao_encontrado", "Cliente nao encontrado.");
  const { results } = await c.env.DB.prepare(
    `SELECT id,plano_nome,preco_centavos,periodicidade,situacao,periodo_inicio,periodo_fim,
            cancelar_no_fim,criada_em FROM assinaturas WHERE cliente_id=? ORDER BY criada_em DESC`
  ).bind(cliente.id).all();
  return c.json({
    ...cliente,
    documento: mascararDocumento(cliente.documento),
    assinaturas: results,
  });
});

app.get("/api/planos", async (c, next) => {
  if (!(await carregarSessao(c))) return erro(c, 401, "nao_autenticado", "Sessao invalida.");
  await next();
}, async (c) => {
  const incluirInativos = c.usuario.papel === "admin";
  const sql = incluirInativos
    ? "SELECT * FROM planos ORDER BY ativo DESC,preco_centavos ASC"
    : "SELECT * FROM planos WHERE ativo=1 ORDER BY preco_centavos ASC";
  const { results } = await c.env.DB.prepare(sql).all();
  return c.json({ planos: results });
});

app.get("/api/planos/:id", async (c, next) => {
  if (!(await carregarSessao(c))) return erro(c, 401, "nao_autenticado", "Sessao invalida.");
  await next();
}, async (c) => {
  const plano = await c.env.DB.prepare("SELECT * FROM planos WHERE id=?").bind(c.req.param("id")).first();
  if (!plano) return erro(c, 404, "nao_encontrado", "Plano nao encontrado.");
  if (!plano.ativo && c.usuario.papel !== "admin") return erro(c, 404, "nao_encontrado", "Plano nao encontrado.");
  return c.json({ plano });
});

app.get("/api/admin/planos", async (c, next) => {
  if (!(await carregarSessao(c))) return erro(c, 401, "nao_autenticado", "Sessao invalida.");
  if (c.usuario.papel !== "admin") return erro(c, 403, "proibido", "Acesso negado.");
  await next();
}, async (c) => {
  const { results } = await c.env.DB.prepare("SELECT * FROM planos ORDER BY ativo DESC,preco_centavos ASC").all();
  return c.json({ planos: results });
});

app.post("/api/admin/planos", async (c, next) => {
  if (!(await carregarSessao(c))) return erro(c, 401, "nao_autenticado", "Sessao invalida.");
  if (c.usuario.papel !== "admin") return erro(c, 403, "proibido", "Acesso negado.");
  await next();
}, protegerCsrf, async (c) => {
  const dados = await body(c);
  const idempotencia = await consultarIdempotencia(c, c.usuario.id, dados);
  if (idempotencia?.existente) return c.json(idempotencia.resposta, idempotencia.status);
  const nome = String(dados?.nome ?? "").trim();
  const descricao = String(dados?.descricao ?? "").trim().slice(0, 500);
  const preco = Number(dados?.preco_centavos);
  const periodicidade = dados?.periodicidade;
  const campos = {};
  if (nome.length < 2 || nome.length > 80) campos.nome = "minimo 2 e maximo 80";
  if (!Number.isSafeInteger(preco) || preco <= 0) campos.preco_centavos = "inteiro positivo";
  if (!["mensal", "anual"].includes(periodicidade)) campos.periodicidade = "mensal ou anual";
  if (Object.keys(campos).length) return erroValidacao(c, "Dados invalidos.", campos);
  const id = uuid();
  try {
    await c.env.DB.prepare(
      "INSERT INTO planos (id,nome,descricao,preco_centavos,periodicidade,ativo) VALUES (?,?,?,?,?,?)"
    ).bind(id, nome, descricao, preco, periodicidade, dados?.ativo === false ? 0 : 1).run();
  } catch (erroBanco) {
    if (String(erroBanco.message).includes("UNIQUE")) return erro(c, 409, "conflito", "Ja existe um plano com este nome.");
    throw erroBanco;
  }
  await auditar(c, {
    atorUsuarioId: c.usuario.id,
    atorPapel: "admin",
    acao: "plano.criado",
    entidadeTipo: "plano",
    entidadeId: id,
    metadados: { nome, preco_centavos: preco, periodicidade },
  });
  const plano = await c.env.DB.prepare("SELECT * FROM planos WHERE id=?").bind(id).first();
  const resposta = { plano };
  await salvarIdempotencia(c, {
    chave: idempotencia?.chave,
    usuarioId: c.usuario.id,
    metodo: idempotencia?.metodo,
    caminho: idempotencia?.caminho,
    hash: idempotencia?.hash,
  }, 201, resposta);
  return c.json(resposta, 201);
});

app.patch("/api/admin/planos/:id", async (c, next) => {
  if (!(await carregarSessao(c))) return erro(c, 401, "nao_autenticado", "Sessao invalida.");
  if (c.usuario.papel !== "admin") return erro(c, 403, "proibido", "Acesso negado.");
  await next();
}, protegerCsrf, async (c) => {
  const anterior = await c.env.DB.prepare("SELECT * FROM planos WHERE id=?").bind(c.req.param("id")).first();
  if (!anterior) return erro(c, 404, "nao_encontrado", "Plano nao encontrado.");
  const dados = await body(c);
  const nome = dados?.nome !== undefined ? String(dados.nome).trim() : anterior.nome;
  const descricao = dados?.descricao !== undefined ? String(dados.descricao).trim().slice(0, 500) : anterior.descricao;
  const preco = dados?.preco_centavos !== undefined ? Number(dados.preco_centavos) : anterior.preco_centavos;
  const periodicidade = dados?.periodicidade !== undefined ? dados.periodicidade : anterior.periodicidade;
  const ativo = dados?.ativo !== undefined ? (dados.ativo ? 1 : 0) : anterior.ativo;
  const campos = {};
  if (nome.length < 2 || nome.length > 80) campos.nome = "minimo 2 e maximo 80";
  if (!Number.isSafeInteger(preco) || preco <= 0) campos.preco_centavos = "inteiro positivo";
  if (!["mensal", "anual"].includes(periodicidade)) campos.periodicidade = "mensal ou anual";
  if (Object.keys(campos).length) return erroValidacao(c, "Dados invalidos.", campos);
  try {
    await c.env.DB.prepare(
      "UPDATE planos SET nome=?,descricao=?,preco_centavos=?,periodicidade=?,ativo=?,atualizado_em=? WHERE id=?"
    ).bind(nome, descricao, preco, periodicidade, ativo, agora(), anterior.id).run();
  } catch (erroBanco) {
    if (String(erroBanco.message).includes("UNIQUE")) return erro(c, 409, "conflito", "Ja existe um plano com este nome.");
    throw erroBanco;
  }
  await auditar(c, {
    atorUsuarioId: c.usuario.id,
    atorPapel: "admin",
    acao: "plano.atualizado",
    entidadeTipo: "plano",
    entidadeId: anterior.id,
    metadados: { antes: anterior, depois: { nome, descricao, preco_centavos: preco, periodicidade, ativo } },
  });
  const plano = await c.env.DB.prepare("SELECT * FROM planos WHERE id=?").bind(anterior.id).first();
  return c.json({ plano });
});

app.get("/api/assinaturas", async (c, next) => {
  if (!(await carregarSessao(c))) return erro(c, 401, "nao_autenticado", "Sessao invalida.");
  if (c.usuario.papel !== "cliente") return erro(c, 403, "proibido", "Acesso negado.");
  await next();
}, async (c) => {
  const cliente = await c.env.DB.prepare("SELECT id FROM clientes WHERE usuario_id=?").bind(c.usuario.id).first();
  if (!cliente) return erro(c, 404, "nao_encontrado", "Cadastro de cliente nao encontrado.");
  const { results } = await c.env.DB.prepare(
    "SELECT * FROM assinaturas WHERE cliente_id=? ORDER BY criada_em DESC LIMIT 100"
  ).bind(cliente.id).all();
  return c.json({ assinaturas: results });
});

app.get("/api/assinaturas/atual", async (c, next) => {
  if (!(await carregarSessao(c))) return erro(c, 401, "nao_autenticado", "Sessao invalida.");
  if (c.usuario.papel !== "cliente") return erro(c, 403, "proibido", "Acesso negado.");
  await next();
}, async (c) => {
  const cliente = await c.env.DB.prepare("SELECT id FROM clientes WHERE usuario_id=?").bind(c.usuario.id).first();
  if (!cliente) return c.json({ assinatura: null });
  const assinatura = await c.env.DB.prepare(
    `SELECT * FROM assinaturas WHERE cliente_id=? AND situacao IN ('pending_checkout','active','past_due','cancel_scheduled')
     ORDER BY criada_em DESC LIMIT 1`
  ).bind(cliente.id).first();
  if (!assinatura) return c.json({ assinatura: null });
  const pagamento = await c.env.DB.prepare(
    `SELECT id,valor_centavos,situacao,vencimento,periodo_inicio,periodo_fim,confirmado_em
     FROM pagamentos WHERE assinatura_id=? ORDER BY criado_em DESC LIMIT 1`
  ).bind(assinatura.id).first();
  return c.json({ assinatura: { ...assinatura, pagamento_atual: pagamento ?? null } });
});

app.post("/api/assinaturas", async (c, next) => {
  if (!(await carregarSessao(c))) return erro(c, 401, "nao_autenticado", "Sessao invalida.");
  if (c.usuario.papel !== "cliente") return erro(c, 403, "proibido", "Acesso negado.");
  await next();
}, protegerCsrf, async (c) => {
  const dados = await body(c);
  const idempotencia = await consultarIdempotencia(c, c.usuario.id, dados);
  if (idempotencia?.existente) return c.json(idempotencia.resposta, idempotencia.status);
  const planoId = String(dados?.plano_id ?? "");
  const usuario = await c.env.DB.prepare(
    "SELECT email_verificado_em FROM usuarios WHERE id=?"
  ).bind(c.usuario.id).first();
  if (!usuario?.email_verificado_em) {
    return erro(c, 422, "email_nao_verificado", "Confirme seu e-mail antes de contratar uma assinatura.");
  }
  const plano = await c.env.DB.prepare("SELECT * FROM planos WHERE id=?").bind(planoId).first();
  if (!plano) return erro(c, 404, "plano_nao_encontrado", "Plano nao encontrado.");
  if (!plano.ativo) return erro(c, 422, "plano_inativo", "Este plano nao esta disponivel para contratacao.");
  const cliente = await c.env.DB.prepare("SELECT id FROM clientes WHERE usuario_id=?").bind(c.usuario.id).first();
  const aberta = await c.env.DB.prepare(
    "SELECT id FROM assinaturas WHERE cliente_id=? AND situacao IN ('pending_checkout','active','past_due','cancel_scheduled')"
  ).bind(cliente.id).first();
  if (aberta) return erro(c, 409, "conflito", "Ja existe uma assinatura em andamento para este cliente.");

  const inicio = agora();
  const fim = adicionaPeriodo(inicio, plano.periodicidade);
  const assinaturaId = uuid();
  const pagamentoId = uuid();
  const idExterno = `sim_${base64(crypto.getRandomValues(new Uint8Array(10))).replace(/[^a-zA-Z0-9]/g, "").slice(0, 16)}`;
  const checkoutToken = await gerarToken(24);
  const checkoutHash = await sha256(checkoutToken);
  const vencimento = isoData(new Date());
  try {
    await c.env.DB.batch([
      c.env.DB.prepare(
        `INSERT INTO assinaturas
         (id,cliente_id,plano_id,situacao,plano_nome,preco_centavos,periodicidade,periodo_inicio,periodo_fim)
         VALUES (?,?,?,?,?,?,?,?,?)`
      ).bind(assinaturaId, cliente.id, plano.id, "pending_checkout", plano.nome, plano.preco_centavos,
        plano.periodicidade, inicio, fim),
      c.env.DB.prepare(
        `INSERT INTO pagamentos
         (id,cliente_id,assinatura_id,valor_centavos,situacao,vencimento,periodo_inicio,periodo_fim,provedor,id_externo,
          token_checkout_hash,token_checkout_expira_em)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`
      ).bind(pagamentoId, cliente.id, assinaturaId, plano.preco_centavos, "pending", vencimento, inicio, fim,
        "simulator", idExterno, checkoutHash, new Date(Date.now() + 30 * 60 * 1000).toISOString()),
    ]);
  } catch (erroBanco) {
    if (String(erroBanco.message).includes("UNIQUE")) return erro(c, 409, "conflito", "Ja existe uma assinatura em andamento para este cliente.");
    throw erroBanco;
  }
  await auditar(c, {
    atorUsuarioId: c.usuario.id,
    atorPapel: "cliente",
    acao: "assinatura.contratada",
    entidadeTipo: "assinatura",
    entidadeId: assinaturaId,
    metadados: { plano_id: plano.id, plano_nome: plano.nome, preco_centavos: plano.preco_centavos, periodicidade: plano.periodicidade, pagamento_id: pagamentoId },
  });
  const assinatura = await c.env.DB.prepare("SELECT * FROM assinaturas WHERE id=?").bind(assinaturaId).first();
  const pagamento = await c.env.DB.prepare("SELECT * FROM pagamentos WHERE id=?").bind(pagamentoId).first();
  const resposta = {
    assinatura,
    pagamento,
    checkout: { url: `/checkout?token=${checkoutToken}` },
  };
  await salvarIdempotencia(c, {
    chave: idempotencia?.chave,
    usuarioId: c.usuario.id,
    metodo: idempotencia?.metodo,
    caminho: idempotencia?.caminho,
    hash: idempotencia?.hash,
  }, 201, resposta);
  return c.json(resposta, 201);
});

app.post("/api/assinaturas/atual/cancelar", async (c, next) => {
  if (!(await carregarSessao(c))) return erro(c, 401, "nao_autenticado", "Sessao invalida.");
  if (c.usuario.papel !== "cliente") return erro(c, 403, "proibido", "Acesso negado.");
  await next();
}, protegerCsrf, async (c) => {
  const cliente = await c.env.DB.prepare("SELECT id FROM clientes WHERE usuario_id=?").bind(c.usuario.id).first();
  const assinatura = await c.env.DB.prepare(
    "SELECT * FROM assinaturas WHERE cliente_id=? AND situacao IN ('pending_checkout','active','past_due','cancel_scheduled') ORDER BY criada_em DESC LIMIT 1"
  ).bind(cliente.id).first();
  if (!assinatura) return erro(c, 404, "nao_encontrado", "Nenhuma assinatura em andamento.");
  if (assinatura.situacao === "cancel_scheduled") return c.json({ assinatura, ja_agendado: true });
  const imediato = assinatura.situacao === "pending_checkout";
  await c.env.DB.batch([
    c.env.DB.prepare(
      imediato
        ? "UPDATE assinaturas SET situacao='canceled',cancelada_em=?,encerrada_em=?,atualizado_em=? WHERE id=?"
        : "UPDATE assinaturas SET situacao='cancel_scheduled',cancelar_no_fim=1,cancelada_em=?,atualizado_em=? WHERE id=?"
    ).bind(...(imediato
      ? [agora(), agora(), agora(), assinatura.id]
      : [agora(), agora(), assinatura.id])),
    c.env.DB.prepare(
      imediato
        ? "UPDATE pagamentos SET situacao='canceled',cancelado_em=?,atualizado_em=? WHERE assinatura_id=? AND situacao IN ('pending','overdue')"
        : "UPDATE pagamentos SET situacao='canceled',cancelado_em=?,atualizado_em=? WHERE assinatura_id=? AND situacao='pending'"
    ).bind(agora(), agora(), assinatura.id),
  ]);
  await auditar(c, {
    atorUsuarioId: c.usuario.id,
    atorPapel: "cliente",
    acao: imediato ? "assinatura.cancelada" : "assinatura.cancelamento_agendado",
    entidadeTipo: "assinatura",
    entidadeId: assinatura.id,
    metadados: { situacao_anterior: assinatura.situacao, periodo_fim: assinatura.periodo_fim },
  });
  const atualizada = await c.env.DB.prepare("SELECT * FROM assinaturas WHERE id=?").bind(assinatura.id).first();
  return c.json({ assinatura: atualizada, ja_agendado: false });
});

app.get("/api/admin/assinaturas", async (c, next) => {
  if (!(await carregarSessao(c))) return erro(c, 401, "nao_autenticado", "Sessao invalida.");
  if (c.usuario.papel !== "admin") return erro(c, 403, "proibido", "Acesso negado.");
  await next();
}, async (c) => {
  const situacao = c.req.query("situacao");
  const pagina = paginacao(c);
  let sql = `SELECT a.*,c.id cliente_id,c.nome_completo,u.email
             FROM assinaturas a JOIN clientes c ON c.id=a.cliente_id JOIN usuarios u ON u.id=c.usuario_id`;
  const binds = [];
  if (situacao && SITUACOES_ASSINATURA.has(situacao)) {
    sql += " WHERE a.situacao=?";
    binds.push(situacao);
  }
  sql += " ORDER BY a.criada_em DESC LIMIT ? OFFSET ?";
  binds.push(pagina.limite, pagina.deslocamento);
  let query = c.env.DB.prepare(sql);
  if (binds.length) query = query.bind(...binds);
  const { results } = await query.all();
  return c.json({ assinaturas: results });
});

app.post("/api/admin/assinaturas/:id/cancelar", async (c, next) => {
  if (!(await carregarSessao(c))) return erro(c, 401, "nao_autenticado", "Sessao invalida.");
  if (c.usuario.papel !== "admin") return erro(c, 403, "proibido", "Acesso negado.");
  await next();
}, protegerCsrf, async (c) => {
  const assinatura = await c.env.DB.prepare("SELECT * FROM assinaturas WHERE id=?").bind(c.req.param("id")).first();
  if (!assinatura) return erro(c, 404, "nao_encontrado", "Assinatura nao encontrada.");
  if (!ABERTAS.includes(assinatura.situacao)) return erro(c, 422, "assinatura_encerrada", "Assinatura ja esta encerrada.");
  if (assinatura.situacao === "cancel_scheduled") return c.json({ assinatura, ja_agendado: true });
  const imediato = assinatura.situacao === "pending_checkout";
  await c.env.DB.batch([
    c.env.DB.prepare(imediato
      ? "UPDATE assinaturas SET situacao='canceled',cancelada_em=?,encerrada_em=?,atualizado_em=? WHERE id=?"
      : "UPDATE assinaturas SET situacao='cancel_scheduled',cancelar_no_fim=1,cancelada_em=?,atualizado_em=? WHERE id=?")
      .bind(...(imediato ? [agora(), agora(), agora(), assinatura.id] : [agora(), agora(), assinatura.id])),
    c.env.DB.prepare("UPDATE pagamentos SET situacao='canceled',cancelado_em=?,atualizado_em=? WHERE assinatura_id=? AND situacao IN ('pending','overdue')")
      .bind(agora(), agora(), assinatura.id),
  ]);
  await auditar(c, {
    atorUsuarioId: c.usuario.id,
    atorPapel: "admin",
    acao: imediato ? "assinatura.cancelada" : "assinatura.cancelamento_agendado",
    entidadeTipo: "assinatura",
    entidadeId: assinatura.id,
  });
  const atualizada = await c.env.DB.prepare("SELECT * FROM assinaturas WHERE id=?").bind(assinatura.id).first();
  return c.json({ assinatura: atualizada, ja_agendado: false });
});

app.get("/api/pagamentos", async (c, next) => {
  if (!(await carregarSessao(c))) return erro(c, 401, "nao_autenticado", "Sessao invalida.");
  if (c.usuario.papel !== "cliente") return erro(c, 403, "proibido", "Acesso negado.");
  await next();
}, async (c) => {
  const cliente = await c.env.DB.prepare("SELECT id FROM clientes WHERE usuario_id=?").bind(c.usuario.id).first();
  const situacao = c.req.query("situacao");
  const pagina = paginacao(c);
  let sql = `SELECT p.*,a.plano_nome,a.periodicidade,a.situacao assinatura_situacao
             FROM pagamentos p JOIN assinaturas a ON a.id=p.assinatura_id
             WHERE p.cliente_id=?`;
  const binds = [cliente?.id];
  if (situacao && SITUACOES_PAGAMENTO.has(situacao)) {
    sql += " AND p.situacao=?";
    binds.push(situacao);
  }
  sql += " ORDER BY p.criado_em DESC LIMIT ? OFFSET ?";
  binds.push(pagina.limite, pagina.deslocamento);
  let query = c.env.DB.prepare(sql).bind(...binds);
  const { results } = await query.all();
  return c.json({ pagamentos: results });
});

app.get("/api/pagamentos/:id", async (c, next) => {
  if (!(await carregarSessao(c))) return erro(c, 401, "nao_autenticado", "Sessao invalida.");
  if (c.usuario.papel !== "cliente") return erro(c, 403, "proibido", "Acesso negado.");
  await next();
}, async (c) => {
  const cliente = await c.env.DB.prepare("SELECT id FROM clientes WHERE usuario_id=?").bind(c.usuario.id).first();
  const pagamento = await c.env.DB.prepare(
    `SELECT p.*,a.plano_nome,a.periodicidade,a.situacao assinatura_situacao
     FROM pagamentos p JOIN assinaturas a ON a.id=p.assinatura_id
     WHERE p.id=? AND p.cliente_id=?`
  ).bind(c.req.param("id"), cliente.id).first();
  if (!pagamento) return erro(c, 404, "nao_encontrado", "Pagamento nao encontrado.");
  return c.json({ pagamento });
});

app.post("/api/pagamentos/:id/checkout", async (c, next) => {
  if (!(await carregarSessao(c))) return erro(c, 401, "nao_autenticado", "Sessao invalida.");
  if (c.usuario.papel !== "cliente") return erro(c, 403, "proibido", "Acesso negado.");
  await next();
}, protegerCsrf, async (c) => {
  if (c.env.NODE_ENV === "production") {
    return erro(c, 422, "simulador_desabilitado", "Checkout local disponivel apenas com o simulador.");
  }
  const cliente = await c.env.DB.prepare("SELECT id FROM clientes WHERE usuario_id=?").bind(c.usuario.id).first();
  const pagamento = await c.env.DB.prepare(
    "SELECT id,situacao,provedor FROM pagamentos WHERE id=? AND cliente_id=?"
  ).bind(c.req.param("id"), cliente.id).first();
  if (!pagamento) return erro(c, 404, "nao_encontrado", "Pagamento nao encontrado.");
  if (pagamento.provedor !== "simulator") return erro(c, 422, "provedor_invalido", "Pagamento nao pertence ao simulador.");
  if (!["pending", "overdue", "failed"].includes(pagamento.situacao)) {
    return erro(c, 422, "pagamento_fora_de_fluxo", "Este pagamento nao esta aguardando pagamento.");
  }
  const token = await gerarToken(24);
  const expira = new Date(Date.now() + 30 * 60 * 1000).toISOString();
  await c.env.DB.prepare(
    `UPDATE pagamentos SET token_checkout_hash=?,token_checkout_expira_em=?,token_checkout_usado_em=NULL,atualizado_em=? WHERE id=?`
  ).bind(await sha256(token), expira, agora(), pagamento.id).run();
  return c.json({ checkout: { url: `/checkout?token=${token}` } }, 201);
});

app.get("/api/admin/pagamentos", async (c, next) => {
  if (!(await carregarSessao(c))) return erro(c, 401, "nao_autenticado", "Sessao invalida.");
  if (c.usuario.papel !== "admin") return erro(c, 403, "proibido", "Acesso negado.");
  await next();
}, async (c) => {
  const situacao = c.req.query("situacao");
  const clienteId = c.req.query("cliente_id");
  const pagina = paginacao(c);
  let sql = `SELECT p.*,a.plano_nome,a.periodicidade,a.situacao assinatura_situacao,c.nome_completo,u.email
             FROM pagamentos p JOIN assinaturas a ON a.id=p.assinatura_id
             JOIN clientes c ON c.id=p.cliente_id JOIN usuarios u ON u.id=c.usuario_id`;
  const filtros = [];
  const binds = [];
  if (situacao && SITUACOES_PAGAMENTO.has(situacao)) {
    filtros.push("p.situacao=?"); binds.push(situacao);
  }
  if (clienteId) {
    filtros.push("p.cliente_id=?"); binds.push(clienteId);
  }
  if (filtros.length) sql += ` WHERE ${filtros.join(" AND ")}`;
  sql += " ORDER BY p.criado_em DESC LIMIT ? OFFSET ?";
  binds.push(pagina.limite, pagina.deslocamento);
  let query = c.env.DB.prepare(sql);
  if (binds.length) query = query.bind(...binds);
  const { results } = await query.all();
  return c.json({ pagamentos: results });
});

app.get("/api/admin/pagamentos/indicadores", async (c, next) => {
  if (!(await carregarSessao(c))) return erro(c, 401, "nao_autenticado", "Sessao invalida.");
  if (c.usuario.papel !== "admin") return erro(c, 403, "proibido", "Acesso negado.");
  await next();
}, async (c) => {
  const clientes = await c.env.DB.prepare("SELECT COUNT(*) total FROM clientes WHERE situacao='ativo'").first();
  const assinaturas = await c.env.DB.prepare(
    "SELECT COUNT(*) total FROM assinaturas WHERE situacao IN ('active','cancel_scheduled')"
  ).first();
  const inadimplentes = await c.env.DB.prepare("SELECT COUNT(*) total FROM assinaturas WHERE situacao='past_due'").first();
  const abertos = await c.env.DB.prepare(
    "SELECT COUNT(*) total FROM pagamentos WHERE situacao IN ('pending','overdue')"
  ).first();
  const mrr = await c.env.DB.prepare(
    `SELECT COALESCE(SUM(CASE WHEN periodicidade='mensal' THEN preco_centavos
                              WHEN periodicidade='anual' THEN CAST(preco_centavos/12 AS INTEGER) ELSE 0 END),0) total
     FROM assinaturas WHERE situacao IN ('active','cancel_scheduled')`
  ).first();
  const mes = agora().slice(0, 7);
  const receita = await c.env.DB.prepare(
    "SELECT COALESCE(SUM(valor_centavos),0) total FROM pagamentos WHERE situacao='confirmed' AND substr(confirmado_em,1,7)=?"
  ).bind(mes).first();
  return c.json({
    clientes_ativos: Number(clientes.total),
    assinaturas_ativas: Number(assinaturas.total),
    assinaturas_inadimplentes: Number(inadimplentes.total),
    pagamentos_em_aberto: Number(abertos.total),
    mrr_centavos: Number(mrr.total),
    receita_mes_centavos: Number(receita.total),
  });
});

app.get("/api/checkout/:token", async (c) => {
  const limite = await limitarRota(c, "checkout", 30, 60 * 1000, 60 * 1000);
  if (limite) return limite;
  const tokenHash = await sha256(c.req.param("token"));
  const pagamento = await c.env.DB.prepare(
    `SELECT p.*,a.plano_nome,a.periodicidade,c.nome_completo
     FROM pagamentos p JOIN assinaturas a ON a.id=p.assinatura_id
     JOIN clientes c ON c.id=p.cliente_id
     WHERE p.token_checkout_hash=? AND p.token_checkout_expira_em>?`
  ).bind(tokenHash, agora()).first();
  if (!pagamento) return erro(c, 404, "nao_encontrado", "Checkout nao encontrado ou expirado.");
  return c.json({
    pagamento: {
      id: pagamento.id,
      valor_centavos: pagamento.valor_centavos,
      situacao: pagamento.situacao,
      vencimento: pagamento.vencimento,
      plano_nome: pagamento.plano_nome,
      periodicidade: pagamento.periodicidade,
    },
    cliente: { nome: pagamento.nome_completo },
    token_usado: Boolean(pagamento.token_checkout_usado_em),
    simulador: c.env.NODE_ENV !== "production" && pagamento.provedor === "simulator",
  });
});

async function aplicarEvento(c, evento) {
  const payload = JSON.parse(evento.payload || "{}");
  const idExterno = payload.external_id ?? null;
  if (!idExterno) throw new Error("pagamento_sem_referencia");
  const pagamento = await c.env.DB.prepare(
    "SELECT * FROM pagamentos WHERE provedor=? AND id_externo=?"
  ).bind(evento.provedor, idExterno).first();
  if (!pagamento) throw new Error("pagamento_desconhecido");
  const valor = payload.valor_centavos;
  if (valor !== null && valor !== undefined && Number(valor) !== Number(pagamento.valor_centavos)) {
    throw new Error("valor_evento_incompativel");
  }
  const ocorrido = payload.occurred_at || agora();
  const assinatura = pagamento.assinatura_id
    ? await c.env.DB.prepare("SELECT * FROM assinaturas WHERE id=?").bind(pagamento.assinatura_id).first()
    : null;

  if (evento.tipo === "payment.pending") return "aguardando_confirmacao";

  if (evento.tipo === "payment.confirmed") {
    if (pagamento.situacao === "confirmed") return "ja_confirmado";
    if (!["pending", "overdue", "failed"].includes(pagamento.situacao)) throw new Error(`transicao_invalida:${pagamento.situacao}`);
    await c.env.DB.prepare(
      "UPDATE pagamentos SET situacao='confirmed',confirmado_em=?,atualizado_em=? WHERE id=?"
    ).bind(ocorrido, agora(), pagamento.id).run();
    if (assinatura && ["pending_checkout", "past_due", "active", "cancel_scheduled"].includes(assinatura.situacao)) {
      const novaSituacao = assinatura.situacao === "pending_checkout" ? "active" : assinatura.situacao;
      await c.env.DB.prepare(
        "UPDATE assinaturas SET situacao=?,periodo_inicio=?,periodo_fim=?,ativada_em=COALESCE(ativada_em,?),atualizado_em=? WHERE id=?"
      ).bind(novaSituacao, pagamento.periodo_inicio, pagamento.periodo_fim, agora(), agora(), assinatura.id).run();
      if (!assinatura.cancelar_no_fim && novaSituacao !== "cancel_scheduled") {
        const inicio = pagamento.periodo_fim;
        const fim = adicionaPeriodo(inicio, assinatura.periodicidade);
        const renovacaoId = uuid();
        const idExternoRenovacao = `sim_${base64(crypto.getRandomValues(new Uint8Array(10))).replace(/[^a-zA-Z0-9]/g, "").slice(0, 16)}`;
        await c.env.DB.prepare(
          `INSERT INTO pagamentos
           (id,cliente_id,assinatura_id,valor_centavos,situacao,vencimento,periodo_inicio,periodo_fim,provedor,id_externo)
           VALUES (?,?,?,?,?,?,?,?,?,?)
           ON CONFLICT(assinatura_id, periodo_inicio) DO NOTHING`
        ).bind(renovacaoId, assinatura.cliente_id, assinatura.id, assinatura.preco_centavos, "pending",
          isoData(new Date(inicio)), inicio, fim, pagamento.provedor, idExternoRenovacao).run();
      }
    }
    await auditar(c, {
      atorPapel: "sistema",
      acao: "pagamento.confirmado",
      entidadeTipo: "pagamento",
      entidadeId: pagamento.id,
      metadados: { evento_id: evento.id, valor_centavos: pagamento.valor_centavos },
    });
    return "pagamento_confirmado";
  }

  if (evento.tipo === "payment.overdue") {
    if (pagamento.situacao !== "pending") return `ignorado:${pagamento.situacao}`;
    await c.env.DB.prepare("UPDATE pagamentos SET situacao='overdue',atualizado_em=? WHERE id=?")
      .bind(agora(), pagamento.id).run();
    if (assinatura?.situacao === "active") {
      await c.env.DB.prepare("UPDATE assinaturas SET situacao='past_due',atualizado_em=? WHERE id=?")
        .bind(agora(), assinatura.id).run();
    }
    await auditar(c, {
      atorPapel: "sistema", acao: "pagamento.vencido", entidadeTipo: "pagamento",
      entidadeId: pagamento.id, metadados: { evento_id: evento.id },
    });
    return "pagamento_vencido";
  }

  if (evento.tipo === "payment.refused") {
    if (!["pending", "overdue"].includes(pagamento.situacao)) return `ignorado:${pagamento.situacao}`;
    await c.env.DB.prepare("UPDATE pagamentos SET situacao='failed',atualizado_em=? WHERE id=?")
      .bind(agora(), pagamento.id).run();
    if (assinatura?.situacao === "active") {
      await c.env.DB.prepare("UPDATE assinaturas SET situacao='past_due',atualizado_em=? WHERE id=?")
        .bind(agora(), assinatura.id).run();
    }
    await auditar(c, {
      atorPapel: "sistema", acao: "pagamento.recusado", entidadeTipo: "pagamento",
      entidadeId: pagamento.id, metadados: { evento_id: evento.id },
    });
    return "pagamento_recusado";
  }

  if (evento.tipo === "payment.canceled") {
    if (!["pending", "overdue"].includes(pagamento.situacao)) return `ignorado:${pagamento.situacao}`;
    await c.env.DB.prepare("UPDATE pagamentos SET situacao='canceled',cancelado_em=?,atualizado_em=? WHERE id=?")
      .bind(ocorrido, agora(), pagamento.id).run();
    if (assinatura?.situacao === "pending_checkout") {
      await c.env.DB.prepare(
        "UPDATE assinaturas SET situacao='canceled',cancelada_em=?,encerrada_em=?,atualizado_em=? WHERE id=?"
      ).bind(agora(), agora(), agora(), assinatura.id).run();
    }
    await auditar(c, {
      atorPapel: "sistema", acao: "pagamento.cancelado", entidadeTipo: "pagamento",
      entidadeId: pagamento.id, metadados: { evento_id: evento.id },
    });
    return "pagamento_cancelado";
  }

  if (evento.tipo === "payment.refunded") {
    if (pagamento.situacao !== "confirmed") return `ignorado:${pagamento.situacao}`;
    await c.env.DB.prepare("UPDATE pagamentos SET situacao='refunded',estornado_em=?,atualizado_em=? WHERE id=?")
      .bind(ocorrido, agora(), pagamento.id).run();
    if (assinatura && ["active", "past_due", "cancel_scheduled"].includes(assinatura.situacao)) {
      await c.env.DB.prepare(
        "UPDATE assinaturas SET situacao='canceled',cancelar_no_fim=1,cancelada_em=?,encerrada_em=?,atualizado_em=? WHERE id=?"
      ).bind(agora(), agora(), agora(), assinatura.id).run();
      await c.env.DB.prepare(
        "UPDATE pagamentos SET situacao='canceled',cancelado_em=?,atualizado_em=? WHERE assinatura_id=? AND situacao IN ('pending','overdue')"
      ).bind(agora(), agora(), assinatura.id).run();
    }
    await auditar(c, {
      atorPapel: "sistema", acao: "pagamento.estornado", entidadeTipo: "pagamento",
      entidadeId: pagamento.id, metadados: { evento_id: evento.id },
    });
    return "pagamento_estornado";
  }

  return "tipo_ignorado";
}

async function processarEventos(c, limite = 10) {
  const agoraIso = agora();
  const { results } = await c.env.DB.prepare(
    `SELECT * FROM eventos_provedor
     WHERE situacao IN ('pending','failed') AND proxima_tentativa_em<=?
     ORDER BY recebido_em ASC LIMIT ?`
  ).bind(agoraIso, limite).all();
  const resultados = [];
  for (const evento of results) {
    await c.env.DB.prepare(
      "UPDATE eventos_provedor SET situacao='processing',processando_desde=?,tentativas=tentativas+1 WHERE id=?"
    ).bind(agoraIso, evento.id).run();
    try {
      const efeito = await aplicarEvento(c, evento);
      await c.env.DB.prepare(
        "UPDATE eventos_provedor SET situacao='processed',resultado=?,processado_em=?,ultimo_erro=NULL WHERE id=?"
      ).bind(efeito, agora(), evento.id).run();
      resultados.push({ id: evento.id, situacao: "processed", resultado: efeito });
    } catch (erroProcesso) {
      const tentativas = Number(evento.tentativas) + 1;
      const atraso = Math.min(2 ** Math.min(tentativas, 8), 300);
      await c.env.DB.prepare(
        "UPDATE eventos_provedor SET situacao='failed',ultimo_erro=?,resultado='erro_transitorio',proxima_tentativa_em=? WHERE id=?"
      ).bind(String(erroProcesso.message).slice(0, 500),
        new Date(Date.now() + atraso * 1000).toISOString(), evento.id).run();
      resultados.push({ id: evento.id, situacao: "failed", erro: erroProcesso.message });
    }
  }
  return resultados;
}

async function receberEvento(c, provedor, corpoBruto, cabecalhos) {
  if (provedor !== "simulator") {
    return { erro: "provedor_desabilitado" };
  }
  if (c.env.NODE_ENV === "production") {
    return { erro: "simulador_desabilitado" };
  }
  if (!corpoBruto) return { erro: "corpo_ausente" };
  if (String(corpoBruto).length > 200000) return { erro: "corpo_grande" };
  if (!c.env.WEBHOOK_SECRET) return { erro: "configuracao_webhook" };
  const recebido = cabecalhos["x-ciclo-signature"] || "";
  const esperado = await hmacSha256(c.env.WEBHOOK_SECRET, String(corpoBruto));
  if (!recebido || recebido.length !== esperado.length) return { erro: "assinatura_invalida" };
  let diferente = 0;
  for (let i = 0; i < esperado.length; i += 1) diferente |= recebido.charCodeAt(i) ^ esperado.charCodeAt(i);
  if (diferente !== 0) return { erro: "assinatura_invalida" };
  let corpo;
  try { corpo = JSON.parse(String(corpoBruto)); } catch { return { erro: "json_invalido" }; }
  const mapa = {
    aprovado: "payment.confirmed",
    recusado: "payment.refused",
    pendente: "payment.pending",
    vencido: "payment.overdue",
    cancelado: "payment.canceled",
    estornado: "payment.refunded",
  };
  const tipo = mapa[corpo?.resultado] ?? corpo?.type;
  const idEvento = corpo?.id ? String(corpo.id) : null;
  if (!idEvento || ![
    "payment.confirmed","payment.refused","payment.pending","payment.overdue","payment.canceled","payment.refunded"
  ].includes(tipo)) return { erro: "evento_invalido" };
  if (corpo.occurred_at) {
    const ocorrido = new Date(corpo.occurred_at).getTime();
    if (!Number.isFinite(ocorrido) || ocorrido < Date.now() - 10 * 60 * 1000 || ocorrido > Date.now() + 5 * 60 * 1000) {
      return { erro: "evento_replay" };
    }
  }
  const payload = {
    id: corpo.id,
    type: corpo.type ?? null,
    external_id: corpo.external_id ?? null,
    occurred_at: corpo.occurred_at ?? agora(),
    valor_centavos: corpo.valor_centavos ?? null,
  };
  const eventoId = uuid();
  const resultadoInsert = await c.env.DB.prepare(
    `INSERT OR IGNORE INTO eventos_provedor
     (id,provedor,id_evento_externo,tipo,payload,assinatura_valida,situacao,proxima_tentativa_em,recebido_em)
     VALUES (?,?,?,?,?,'1','pending',?,?)`
  ).bind(eventoId, provedor, idEvento, tipo, JSON.stringify(payload), agora(), agora()).run();
  if (resultadoInsert.meta.changes === 0) return { duplicado: true, eventoId: null };
  const evento = await c.env.DB.prepare(
    "SELECT * FROM eventos_provedor WHERE id=?"
  ).bind(eventoId).first();
  await processarEventos(c, 10);
  return { duplicado: false, eventoId: evento.id };
}

app.post("/api/checkout/:token/simular", async (c) => {
  const limite = await limitarRota(c, "checkout", 30, 60 * 1000, 60 * 1000);
  if (limite) return limite;
  if (c.env.NODE_ENV === "production") return erro(c, 404, "simulador_desabilitado", "Recurso indisponivel.");
  const dados = await body(c);
  const resultado = String(dados?.resultado ?? "");
  if (resultado === "falha_comunicacao") {
    return erro(c, 502, "falha_comunicacao", "Falha de comunicacao simulada. O pagamento continua pendente.");
  }
  const tipos = new Set(["aprovado", "recusado", "pendente", "vencido", "cancelado", "estornado"]);
  if (!tipos.has(resultado)) return erro(c, 422, "resultado_invalido", "Resultado de simulacao desconhecido.");
  const tokenHash = await sha256(c.req.param("token"));
  const pagamento = await c.env.DB.prepare(
    "SELECT * FROM pagamentos WHERE token_checkout_hash=?"
  ).bind(tokenHash).first();
  if (!pagamento) return erro(c, 404, "nao_encontrado", "Checkout nao encontrado, expirado ou ja utilizado.");
  const usuario = await c.env.DB.prepare(
    `SELECT u.id FROM usuarios u JOIN clientes c ON c.usuario_id=u.id WHERE c.id=?`
  ).bind(pagamento.cliente_id).first();
  const idempotencia = await consultarIdempotencia(c, usuario?.id, dados);
  if (idempotencia?.existente) return c.json(idempotencia.resposta, idempotencia.status);
  if (pagamento.token_checkout_usado_em) return erro(c, 404, "nao_encontrado", "Checkout nao encontrado, expirado ou ja utilizado.");
  if (!pagamento.token_checkout_expira_em || new Date(pagamento.token_checkout_expira_em).getTime() <= Date.now()) {
    return erro(c, 404, "nao_encontrado", "Checkout nao encontrado, expirado ou ja utilizado.");
  }
  if (pagamento.provedor !== "simulator") return erro(c, 422, "provedor_invalido", "Pagamento nao pertence ao simulador.");
  const consumo = await c.env.DB.prepare(
    `UPDATE pagamentos
     SET token_checkout_usado_em=?,atualizado_em=?
     WHERE id=? AND token_checkout_hash=? AND token_checkout_usado_em IS NULL
       AND token_checkout_expira_em>? AND situacao IN ('pending','overdue','failed')
       AND provedor='simulator'`
  ).bind(agora(), agora(), pagamento.id, await sha256(c.req.param("token")), agora()).run();
  if ((consumo.meta?.changes ?? 0) !== 1) {
    return erro(c, 404, "nao_encontrado", "Checkout nao encontrado, expirado ou ja utilizado.");
  }

  const mapa = {
    aprovado: "payment.confirmed",
    recusado: "payment.refused",
    pendente: "payment.pending",
    vencido: "payment.overdue",
    cancelado: "payment.canceled",
    estornado: "payment.refunded",
  };
  const tipo = mapa[resultado];
  if (resultado === "estornado" && pagamento.situacao !== "confirmed") {
    return erro(c, 422, "pagamento_fora_de_fluxo", "Somente pagamento confirmado pode ser estornado.");
  }
  const evento = {
    id: `evt_${base64(crypto.getRandomValues(new Uint8Array(12))).replace(/[^a-zA-Z0-9]/g, "").slice(0, 16)}`,
    type: tipo,
    external_id: pagamento.id_externo,
    occurred_at: agora(),
    valor_centavos: pagamento.valor_centavos,
  };
  if (!c.env.WEBHOOK_SECRET) return erro(c, 503, "configuracao_webhook", "Configuracao de webhook indisponivel.");
  const recebido = await receberEvento(c, "simulator", JSON.stringify(evento), {
    "x-ciclo-signature": await hmacSha256(c.env.WEBHOOK_SECRET, JSON.stringify(evento)),
  });
  if (recebido.erro) return erro(c, 422, recebido.erro, "Nao foi possivel processar o evento.");
  const atual = await c.env.DB.prepare("SELECT situacao FROM pagamentos WHERE id=?").bind(pagamento.id).first();
  const resposta = { ok: true, evento: tipo, situacao_atual: atual?.situacao ?? pagamento.situacao };
  await salvarIdempotencia(c, {
    chave: idempotencia?.chave,
    usuarioId: usuario?.id,
    metodo: idempotencia?.metodo,
    caminho: idempotencia?.caminho,
    hash: idempotencia?.hash,
  }, 202, resposta);
  return c.json(resposta, 202);
});

app.post("/api/webhooks/:provedor", async (c) => {
  const limite = await limitarRota(c, "webhooks", 60, 60 * 1000, 60 * 1000);
  if (limite) return limite;
  const provedor = c.req.param("provedor");
  const bruto = await c.req.text();
  const recebido = await receberEvento(c, provedor, bruto, {
    "x-ciclo-signature": c.req.header("X-Ciclo-Signature") || "",
  });
  if (recebido.erro === "provedor_desabilitado" || recebido.erro === "simulador_desabilitado") {
    return erro(c, 404, "simulador_desabilitado", "Provedor indisponivel.");
  }
  if (recebido.erro === "assinatura_invalida") return erro(c, 401, "assinatura_invalida", "Assinatura do evento invalida.");
  if (recebido.erro === "corpo_ausente") return erro(c, 400, "corpo_ausente", "Corpo do evento ausente.");
  if (recebido.erro === "corpo_grande") return erro(c, 413, "corpo_grande", "Evento excede o limite permitido.");
  if (recebido.erro === "json_invalido") return erro(c, 400, "json_invalido", "Evento nao e um JSON valido.");
  if (recebido.erro === "evento_invalido") return erro(c, 422, "evento_invalido", "Evento sem identificador ou tipo reconhecido.");
  if (recebido.erro === "evento_replay") return erro(c, 422, "evento_replay", "Evento fora da janela temporal permitida.");
  if (recebido.erro === "configuracao_webhook") return erro(c, 503, "configuracao_webhook", "Configuracao de webhook indisponivel.");
  return c.json({ recebido: true, duplicado: recebido.duplicado });
});

app.post("/api/admin/pagamentos/:id/estornar", async (c, next) => {
  if (!(await carregarSessao(c))) return erro(c, 401, "nao_autenticado", "Sessao invalida.");
  if (c.usuario.papel !== "admin") return erro(c, 403, "proibido", "Acesso negado.");
  await next();
}, protegerCsrf, async (c) => {
  const pagamento = await c.env.DB.prepare("SELECT * FROM pagamentos WHERE id=?").bind(c.req.param("id")).first();
  if (!pagamento) return erro(c, 404, "nao_encontrado", "Pagamento nao encontrado.");
  if (pagamento.situacao !== "confirmed") return erro(c, 422, "estorno_invalido", "Somente pagamentos confirmados podem ser estornados.");
  if (!pagamento.id_externo) return erro(c, 422, "sem_id_externo", "Pagamento sem identificador no provedor.");
  if (pagamento.provedor !== "simulator") return erro(c, 422, "provedor_desabilitado", "A integracao externa nao esta habilitada.");
  if (c.env.NODE_ENV === "production") return erro(c, 422, "simulador_desabilitado", "Simulador desabilitado neste ambiente.");
  const evento = {
    id: `evt_${base64(crypto.getRandomValues(new Uint8Array(12))).replace(/[^a-zA-Z0-9]/g, "").slice(0, 16)}`,
    type: "payment.refunded",
    external_id: pagamento.id_externo,
    occurred_at: agora(),
    valor_centavos: pagamento.valor_centavos,
  };
  if (!c.env.WEBHOOK_SECRET) return erro(c, 503, "configuracao_webhook", "Configuracao de webhook indisponivel.");
  const recebido = await receberEvento(c, "simulator", JSON.stringify(evento), {
    "x-ciclo-signature": await hmacSha256(c.env.WEBHOOK_SECRET, JSON.stringify(evento)),
  });
  if (recebido.erro) return erro(c, 422, recebido.erro, "Nao foi possivel processar o estorno.");
  await auditar(c, {
    atorUsuarioId: c.usuario.id,
    atorPapel: "admin",
    acao: "pagamento.estorno_solicitado",
    entidadeTipo: "pagamento",
    entidadeId: pagamento.id,
    metadados: { valor_centavos: pagamento.valor_centavos },
  });
  return c.json({ ok: true, situacao: "em_processamento" }, 202);
});

app.get("/api/admin/eventos", async (c, next) => {
  if (!(await carregarSessao(c))) return erro(c, 401, "nao_autenticado", "Sessao invalida.");
  if (c.usuario.papel !== "admin") return erro(c, 403, "proibido", "Acesso negado.");
  await next();
}, async (c) => {
  const situacao = c.req.query("situacao");
  const pagina = paginacao(c);
  const permitidas = new Set(["pending", "processing", "processed", "failed", "ignored"]);
  let sql = "SELECT id,provedor,id_evento_externo,tipo,situacao,tentativas,resultado,ultimo_erro,recebido_em,processado_em,proxima_tentativa_em FROM eventos_provedor";
  if (situacao && permitidas.has(situacao)) sql += " WHERE situacao=?";
  sql += " ORDER BY recebido_em DESC LIMIT ? OFFSET ?";
  const query = situacao && permitidas.has(situacao)
    ? c.env.DB.prepare(sql).bind(situacao, pagina.limite, pagina.deslocamento)
    : c.env.DB.prepare(sql).bind(pagina.limite, pagina.deslocamento);
  const { results } = await query.all();
  return c.json({ eventos: results });
});

app.post("/api/admin/eventos/:id/reprocessar", async (c, next) => {
  if (!(await carregarSessao(c))) return erro(c, 401, "nao_autenticado", "Sessao invalida.");
  if (c.usuario.papel !== "admin") return erro(c, 403, "proibido", "Acesso negado.");
  await next();
}, protegerCsrf, async (c) => {
  const evento = await c.env.DB.prepare(
    "SELECT id,situacao FROM eventos_provedor WHERE id=?"
  ).bind(c.req.param("id")).first();
  if (!evento || !["failed", "ignored", "processed"].includes(evento.situacao)) {
    return erro(c, 409, "evento_nao_reprocessavel", "Evento nao pode ser reprocessado agora.");
  }
  await c.env.DB.prepare(
    "UPDATE eventos_provedor SET situacao='pending',proxima_tentativa_em=?,processando_desde=NULL,ultimo_erro=NULL WHERE id=?"
  ).bind(agora(), evento.id).run();
  await auditar(c, {
    atorUsuarioId: c.usuario.id,
    atorPapel: "admin",
    acao: "evento.reprocessado",
    entidadeTipo: "evento_provedor",
    entidadeId: evento.id,
  });
  return c.json({ ok: true }, 202);
});

app.get("/api/admin/auditoria", async (c, next) => {
  if (!(await carregarSessao(c))) return erro(c, 401, "nao_autenticado", "Sessao invalida.");
  if (c.usuario.papel !== "admin") return erro(c, 403, "proibido", "Acesso negado.");
  await next();
}, async (c) => {
  let sql = "SELECT id,ator_usuario_id,ator_papel,acao,entidade_tipo,entidade_id,metadados,ip,criado_em FROM auditoria";
  const binds = [];
  const pagina = paginacao(c);
  const filtros = [];
  for (const [queryName, column, max] of [
    ["acao", "acao", 80],
    ["entidade_tipo", "entidade_tipo", 40],
    ["entidade_id", "entidade_id", 60],
  ]) {
    const valor = c.req.query(queryName)?.trim().slice(0, max);
    if (valor) {
      filtros.push(`${column}=?`);
      binds.push(valor);
    }
  }
  if (filtros.length) sql += ` WHERE ${filtros.join(" AND ")}`;
  sql += " ORDER BY criado_em DESC,id DESC LIMIT ? OFFSET ?";
  binds.push(pagina.limite, pagina.deslocamento);
  let query = c.env.DB.prepare(sql).bind(...binds);
  const { results } = await query.all();
  return c.json({ registros: results });
});

function ultimoDiaMes(ano, mes) {
  return new Date(Date.UTC(ano, mes, 0)).getUTCDate();
}

function resolverPeriodo(query) {
  const tipo = query.periodo || "mes";
  if (!["mes", "trimestre", "ano", "personalizado"].includes(tipo)) {
    return null;
  }
  const hoje = new Date();
  if (tipo === "mes") {
    const mes = query.mes && /^\d{4}-\d{2}$/.test(query.mes)
      ? query.mes
      : hoje.toISOString().slice(0, 7);
    const [ano, numero] = mes.split("-").map(Number);
    if (ano < 2000 || ano > 2100 || numero < 1 || numero > 12) return null;
    return { tipo, inicio: `${mes}-01`, fim: `${mes}-${String(ultimoDiaMes(ano, numero)).padStart(2, "0")}`, meses: 1 };
  }
  if (tipo === "ano") {
    const ano = query.ano && /^\d{4}$/.test(query.ano) ? Number(query.ano) : hoje.getUTCFullYear();
    if (ano < 2000 || ano > 2100) return null;
    return { tipo, inicio: `${ano}-01-01`, fim: `${ano}-12-31`, meses: 12 };
  }
  if (tipo === "trimestre") {
    const ano = query.ano && /^\d{4}$/.test(query.ano) ? Number(query.ano) : hoje.getUTCFullYear();
    const trimestre = Number(query.trimestre || Math.floor(hoje.getUTCMonth() / 3) + 1);
    if (ano < 2000 || ano > 2100 || trimestre < 1 || trimestre > 4) return null;
    const inicioMes = (trimestre - 1) * 3 + 1;
    const fimMes = inicioMes + 2;
    return {
      tipo,
      inicio: `${ano}-${String(inicioMes).padStart(2, "0")}-01`,
      fim: `${ano}-${String(fimMes).padStart(2, "0")}-${ultimoDiaMes(ano, fimMes)}`,
      meses: 3,
    };
  }
  const inicio = query.inicio;
  const fim = query.fim;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(inicio || "") || !/^\d{4}-\d{2}-\d{2}$/.test(fim || "") || inicio > fim) return null;
  function dataValidaISO(valor) {
    const [ano, mes, dia] = valor.split("-").map(Number);
    if (ano < 2000 || ano > 2100) return false;
    const data = new Date(Date.UTC(ano, mes - 1, dia));
    return data.getUTCFullYear() === ano && data.getUTCMonth() === mes - 1 && data.getUTCDate() === dia;
  }
  if (!dataValidaISO(inicio) || !dataValidaISO(fim)) return null;
  const [ai, mi] = inicio.split("-").map(Number);
  const [af, mf] = fim.split("-").map(Number);
  const meses = (af - ai) * 12 + mf - mi + 1;
  if (meses > 60) return null;
  return { tipo, inicio, fim, meses };
}

app.get("/api/admin/financeiro", async (c, next) => {
  if (!(await carregarSessao(c))) return erro(c, 401, "nao_autenticado", "Sessao invalida.");
  if (c.usuario.papel !== "admin") return erro(c, 403, "proibido", "Acesso negado.");
  await next();
}, async (c) => {
  const periodo = resolverPeriodo(Object.fromEntries(new URL(c.req.url).searchParams));
  if (!periodo) return erroValidacao(c, "Periodo invalido.");
  const hoje = isoData(new Date());
  const recebido = await c.env.DB.prepare(
    "SELECT COALESCE(SUM(valor_centavos),0) total FROM pagamentos WHERE situacao='confirmed' AND substr(confirmado_em,1,10)>=? AND substr(confirmado_em,1,10)<=?"
  ).bind(periodo.inicio, periodo.fim).first();
  const aReceber = await c.env.DB.prepare(
    "SELECT COALESCE(SUM(valor_centavos),0) total FROM pagamentos WHERE situacao IN ('pending','overdue') AND vencimento>=? AND vencimento<=? AND vencimento>=?"
  ).bind(periodo.inicio, periodo.fim, hoje).first();
  const atrasado = await c.env.DB.prepare(
    "SELECT COALESCE(SUM(valor_centavos),0) total FROM pagamentos WHERE situacao IN ('pending','overdue') AND vencimento>=? AND vencimento<=? AND vencimento<?"
  ).bind(periodo.inicio, periodo.fim, hoje).first();
  const assinaturas = await c.env.DB.prepare(
    "SELECT COUNT(*) total FROM assinaturas WHERE situacao IN ('active','cancel_scheduled')"
  ).first();
  const serie = [];
  const inicio = new Date(`${periodo.inicio}T00:00:00Z`);
  const fim = new Date(`${periodo.fim}T00:00:00Z`);
  for (let cursor = new Date(Date.UTC(inicio.getUTCFullYear(), inicio.getUTCMonth(), 1));
    cursor <= fim;
    cursor = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 1))) {
    const mes = cursor.toISOString().slice(0, 7);
    const recebidoMes = await c.env.DB.prepare(
      "SELECT COALESCE(SUM(valor_centavos),0) total FROM pagamentos WHERE situacao='confirmed' AND substr(confirmado_em,1,7)=?"
    ).bind(mes).first();
    const previstoMes = await c.env.DB.prepare(
      "SELECT COALESCE(SUM(valor_centavos),0) total FROM pagamentos WHERE situacao IN ('pending','overdue') AND substr(vencimento,1,7)=?"
    ).bind(mes).first();
    serie.push({ mes, recebido_centavos: Number(recebidoMes.total), previsto_centavos: Number(previstoMes.total) });
  }
  return c.json({
    periodo,
    indicadores: {
      receita_recebida_centavos: Number(recebido.total),
      valores_a_receber_centavos: Number(aReceber.total),
      pagamentos_atrasados_centavos: Number(atrasado.total),
      assinaturas_ativas: Number(assinaturas.total),
    },
    serie,
  });
});

async function executarCicloD1(env) {
  await env.DB.prepare(
    "UPDATE eventos_provedor SET situacao='pending',processando_desde=NULL WHERE situacao='processing' AND processando_desde<?"
  ).bind(new Date(Date.now() - 5 * 60 * 1000).toISOString()).run();
  const hoje = isoData(new Date());
  const vencidos = await env.DB.prepare(
    "UPDATE pagamentos SET situacao='overdue',atualizado_em=? WHERE situacao='pending' AND vencimento<?"
  ).bind(agora(), hoje).run();
  await env.DB.prepare(
    `UPDATE assinaturas SET situacao='past_due',atualizado_em=? 
     WHERE situacao='active' AND periodo_fim<?`
  ).bind(agora(), agora()).run();
  const encerradas = await env.DB.prepare(
    `UPDATE assinaturas SET situacao='canceled',encerrada_em=?,atualizado_em=? 
     WHERE situacao='cancel_scheduled' AND periodo_fim<=?`
  ).bind(agora(), agora(), agora()).run();
  const expiradas = await env.DB.prepare(
    `UPDATE assinaturas SET situacao='expired',encerrada_em=?,atualizado_em=? 
     WHERE situacao='pending_checkout' AND criada_em<?`
  ).bind(agora(), agora(), new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString()).run();
  await env.DB.prepare(
    "UPDATE pagamentos SET situacao='canceled',cancelado_em=?,atualizado_em=? WHERE situacao IN ('pending','overdue') AND assinatura_id IN (SELECT id FROM assinaturas WHERE situacao='expired')"
  ).bind(agora(), agora()).run();
  const processados = await processarEventos({ env });
  return {
    vencidos: vencidos.meta?.changes ?? 0,
    encerradas: encerradas.meta?.changes ?? 0,
    expiradas: expiradas.meta?.changes ?? 0,
    eventos: processados.length,
  };
}


app.all("/api/*", async (c) => erro(c, 404, "nao_encontrado", "Rota nao encontrada."));

app.notFound(async (c) => {
  if (c.req.url.includes("/api/")) return erro(c, 404, "nao_encontrado", "Rota nao encontrada.");
  return c.text("Pagina nao encontrada.", 404);
});

export default {
  fetch: app.fetch,
  async scheduled(_event, env, ctx) {
    ctx.waitUntil((async () => {
      await executarCicloD1(env);
    })());
  },
};
