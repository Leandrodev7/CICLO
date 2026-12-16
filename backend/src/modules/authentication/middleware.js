import { consultar } from "../../shared/db.js";
import { AppError, erroNaoAutenticado } from "../../shared/errors.js";
import { COOKIE_SESSAO, lerCookies } from "../../shared/cookies.js";
import { sha256 } from "../../shared/security.js";
import { config } from "../../config/index.js";
import { origemDaAplicacaoPermitida } from "../../shared/origin.js";

async function carregarSessao(req) {
  const cookies = lerCookies(req.headers.cookie);
  const token = cookies[COOKIE_SESSAO];
  if (!token) return null;

  const { rows } = await consultar(
    `SELECT s.id AS sessao_id, s.csrf_token, s.mfa_verificado,
            u.id, u.email, u.papel, u.email_verificado_em, u.mfa_habilitado, u.desativado_em
     FROM sessoes s
     JOIN usuarios u ON u.id = s.usuario_id
     WHERE s.token_hash = $1 AND s.revogada_em IS NULL AND s.expira_em > now()`,
    [sha256(token)]
  );

  const linha = rows[0];
  if (!linha || linha.desativado_em) return null;

  return {
    usuario: {
      id: linha.id,
      email: linha.email,
      papel: linha.papel,
      email_verificado: Boolean(linha.email_verificado_em),
      mfa_habilitado: linha.mfa_habilitado,
    },
    sessao: {
      id: linha.sessao_id,
      csrfToken: linha.csrf_token,
      mfaVerificado: linha.mfa_verificado,
    },
  };
}

export async function autenticar(req, res, next) {
  const contexto = await carregarSessao(req);
  if (!contexto) throw erroNaoAutenticado();

  req.usuario = contexto.usuario;
  req.sessao = contexto.sessao;

  if (!contexto.sessao.mfaVerificado) {
    const permitido = ["/mfa", "/logout", "/me"].includes(req.path);
    if (!permitido) {
      throw new AppError(
        403,
        "mfa_pendente",
        "Conclua a verificacao em duas etapas para continuar."
      );
    }
  }

  void consultar("UPDATE sessoes SET vista_em = now() WHERE id = $1", [
    contexto.sessao.id,
  ]).catch(() => {});

  next();
}

export async function autenticarOpcional(req, res, next) {
  const contexto = await carregarSessao(req);
  req.usuario = contexto?.usuario ?? null;
  req.sessao = contexto?.sessao ?? null;
  next();
}

export function exigirPapel(...papeis) {
  return (req, res, next) => {
    if (!req.usuario) throw erroNaoAutenticado();
    if (!papeis.includes(req.usuario.papel)) throw new AppError(403, "proibido", "Acesso negado.");
    next();
  };
}

export function protegerCsrf(req, res, next) {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
  if (!req.sessao) return next(); // rotas publicas (login, cadastro, checkout)

  const origem = req.get("origin");
  if (origem && !origemDaAplicacaoPermitida(origem, config.appUrl, config.producao)) {
    throw new AppError(403, "origem_invalida", "Origem da requisicao nao permitida.");
  }

  const enviado = req.get("x-csrf-token");
  if (!enviado || enviado.length !== req.sessao.csrfToken.length) {
    throw new AppError(403, "csrf_invalido", "Token CSRF ausente ou invalido.");
  }
  let diferenca = 0;
  for (let i = 0; i < enviado.length; i += 1) {
    diferenca |= enviado.charCodeAt(i) ^ req.sessao.csrfToken.charCodeAt(i);
  }
  if (diferenca !== 0) {
    throw new AppError(403, "csrf_invalido", "Token CSRF ausente ou invalido.");
  }

  next();
}

export function origemPermitida(req, res, next) {
  const origem = req.get("origin");
  if (origem && !origemDaAplicacaoPermitida(origem, config.appUrl, config.producao)) {
    return res.status(403).json({
      erro: { codigo: "origem_invalida", mensagem: "Origem nao permitida." },
    });
  }
  next();
}

export { COOKIE_SESSAO };

