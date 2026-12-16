import { Router } from "express";
import { config } from "../../config/index.js";
import {
  AppError,
  erroNaoAutenticado,
  erroProibido,
  erroValidacao,
} from "../../shared/errors.js";
import {
  aplicarAtrasoLogin,
  atrasoProgressivoLogin,
  criarLimitador,
  podeTentarLogin,
  registrarFalhaLogin,
  registrarTentativaLoginGlobal,
  limparFalhasLogin,
} from "../../shared/ratelimit.js";
import { auditar } from "../audit/audit.js";
import { comTransacao } from "../../shared/db.js";
import { logger } from "../../shared/logger.js";
import {
  autenticarLogin,
  concluirMfa,
  encerrarSessao,
  erroSessaoInvalida,
  obterPerfil,
  redefinirSenha,
  reenviarVerificacao,
  registrarCliente,
  solicitarRedefinicao,
  verificarEmail,
} from "./service.js";
import { COOKIE_CSRF, COOKIE_SESSAO, definirCookie, limparCookie } from "../../shared/cookies.js";
import { booleano, email, objeto, senha, texto } from "../../shared/validate.js";

export const rotasAutenticacao = Router();

const limitarCadastro = criarLimitador("cadastro");
const limitarLoginPorIp = criarLimitador("login");
const limitarSenha = criarLimitador("senha");
const limitarVerificacaoEmail = criarLimitador("verificacaoEmail");

function aplicarCookies(res, sessao) {
  definirCookie(res, COOKIE_SESSAO, sessao.token, { maxAge: 8 * 60 * 60 * 1000 });
  definirCookie(res, COOKIE_CSRF, sessao.csrf, {
    maxAge: 8 * 60 * 60 * 1000,
    httpOnly: false,
  });
}

function limparCookies(res) {
  limparCookie(res, COOKIE_SESSAO);
  limparCookie(res, COOKIE_CSRF);
}

// Auditoria de falha/bloqueio roda depois do COMMIT do contador. E best-effort:
// se falhar, registra o erro sem apagar a protecao ja persistida nem trocar a
// resposta de autenticacao por um erro secundario.
async function auditarFalhaMfa(req, acao, metadados = {}) {
  try {
    await comTransacao((client) =>
      auditar(client, {
        atorUsuarioId: req.usuario.id,
        atorPapel: req.usuario.papel,
        acao,
        entidadeTipo: "usuario",
        entidadeId: req.usuario.id,
        metadados,
        ip: req.ip,
      })
    );
  } catch (erro) {
    logger.error("Falha ao auditar tentativa de MFA", {
      acao,
      usuarioId: req.usuario.id,
      erro: erro.message,
    });
  }
}

rotasAutenticacao.post("/registrar", limitarCadastro, async (req, res) => {
  const corpo = objeto(req.body);
  const dados = {
    email: email(corpo.email),
    senha: senha(corpo.senha),
    nomeCompleto: texto(corpo.nome_completo, "nome_completo", { min: 3, max: 120 }),
    telefone: corpo.telefone ? texto(corpo.telefone, "telefone", { max: 30 }) : null,
  };

  const resultado = await registrarCliente(dados, {
    ip: req.ip,
    userAgent: req.get("user-agent")?.slice(0, 300) ?? null,
  });

  aplicarCookies(res, resultado.sessao);
  res.status(201).json({
    usuario: resultado.usuario,
    cliente: resultado.cliente,
    email_verificacao_pendente: true,
  });
});

rotasAutenticacao.post("/login", limitarLoginPorIp, async (req, res) => {
  const corpo = objeto(req.body);
  const dadosEmail = email(corpo.email);
  const senhaInformada = typeof corpo.senha === "string" ? corpo.senha : "";

  // Teto global suave por conta (todos os IPs somados): atrasa de forma
  // progressiva, mas nunca bloqueia a conta. Aplicado antes de qualquer
  // decisao para nao revelar se o e-mail existe.
  const tentativasGlobais = await registrarTentativaLoginGlobal(dadosEmail);
  await aplicarAtrasoLogin(atrasoProgressivoLogin(tentativasGlobais));

  const estado = await podeTentarLogin(dadosEmail, req.ip);
  if (!estado.permitido) {
    res.set("Retry-After", String(Math.ceil(estado.restante / 1000)));
    throw erroProibido(
      "Muitas tentativas. Aguarde alguns minutos antes de tentar novamente."
    );
  }

  const resultado = await autenticarLogin(
    { email: dadosEmail, senha: senhaInformada },
    { ip: req.ip, userAgent: req.get("user-agent")?.slice(0, 300) ?? null }
  );

  if (!resultado.ok) {
    await registrarFalhaLogin(dadosEmail, req.ip);
    await comTransacao(async (client) => {
      await auditar(client, {
        atorPapel: null,
        acao: "auth.login.falhou",
        entidadeTipo: "usuario",
        metadados: { email: dadosEmail },
        ip: req.ip,
      });
    });
    throw erroProibido("E-mail ou senha incorretos.");
  }

  await limparFalhasLogin(dadosEmail, req.ip);
  aplicarCookies(res, resultado.sessao);
  res.json({
    usuario: resultado.usuario,
    mfa_requerido: resultado.mfaPendente,
  });
});

rotasAutenticacao.post("/mfa", async (req, res) => {
  if (!req.usuario || !req.sessao) throw erroSessaoInvalida();

  const corpo = objeto(req.body);
  const resultado = await concluirMfa(req.usuario.id, req.sessao.id, String(corpo.codigo ?? ""), {
    ip: req.ip,
  });

  if (resultado.ok) {
    res.json({ ok: true });
    return;
  }

  if (resultado.motivo === "bloqueado") {
    if (resultado.bloqueioIniciado) {
      await auditarFalhaMfa(req, "auth.mfa.bloqueado", {
        bloqueio_ms: resultado.restante,
      });
    }
    res.set("Retry-After", String(Math.ceil(resultado.restante / 1000)));
    throw new AppError(
      429,
      "mfa_bloqueado",
      "Muitas tentativas de verificacao. Aguarde antes de tentar novamente."
    );
  }

  // Codigo incorreto ou passo ja utilizado: falha efetiva de credencial.
  await auditarFalhaMfa(req, "auth.mfa.falhou");
  throw erroProibido("Codigo de verificacao invalido.");
});

rotasAutenticacao.post("/logout", async (req, res) => {
  if (req.usuario && req.sessao) {
    await encerrarSessao(req.sessao.id, req.usuario.id, {
      ip: req.ip,
      papel: req.usuario.papel,
    });
  }
  limparCookies(res);
  res.status(204).end();
});

rotasAutenticacao.get("/me", async (req, res) => {
  if (!req.usuario) throw erroNaoAutenticado();
  const perfil = await obterPerfil(req.usuario.id);
  res.json(perfil);
});

rotasAutenticacao.post("/email/verificar", limitarVerificacaoEmail, async (req, res) => {
  const corpo = objeto(req.body);
  const token = texto(corpo.token, "token", { min: 20, max: 200 });
  await verificarEmail(token, { ip: req.ip });
  res.json({ ok: true });
});

rotasAutenticacao.post("/senha/solicitar", limitarSenha, async (req, res) => {
  const corpo = objeto(req.body);
  const dadosEmail = email(corpo.email);
  await solicitarRedefinicao(dadosEmail, { ip: req.ip });
  // Resposta identica exista ou nao a conta, para evitar enumeracao.
  res.status(202).json({
    mensagem: "Se o e-mail estiver cadastrado, as instrucoes de redefinicao serao colocadas na fila de envio. Nesta demonstracao gratuita, o envio real de e-mail nao esta configurado.",
  });
});

rotasAutenticacao.post("/senha/redefinir", limitarSenha, async (req, res) => {
  const corpo = objeto(req.body);
  const token = texto(corpo.token, "token", { min: 20, max: 200 });
  const novaSenha = senha(corpo.senha);
  await redefinirSenha(token, novaSenha, { ip: req.ip });
  res.json({ ok: true });
});

// Apenas desenvolvimento/teste: emite novo token e invalida os anteriores.
// A resposta e sempre generica, sem revelar existencia de conta.
if (!config.producao) {
  rotasAutenticacao.post("/dev/reenviar-verificacao", limitarVerificacaoEmail, async (req, res) => {
    const corpo = objeto(req.body);
    const destino = email(corpo.email);
    await reenviarVerificacao(destino, { ip: req.ip });
    res.status(202).json({ ok: true });
  });
}

export function validarBooleano(valor, campo) {
  return booleano(valor, campo);
}

export { erroValidacao };
