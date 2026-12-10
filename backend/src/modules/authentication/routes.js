import { Router } from "express";
import { enviarEmail, lerOutbox } from "../../shared/mailer.js";
import { config } from "../../config/index.js";
import {
  erroNaoAutenticado,
  erroProibido,
  erroValidacao,
} from "../../shared/errors.js";
import {
  podeTentarLogin,
  registrarFalhaLogin,
  limparFalhasLogin,
} from "../../shared/ratelimit.js";
import { auditar } from "../audit/audit.js";
import { comTransacao } from "../../shared/db.js";
import {
  autenticarLogin,
  concluirMfa,
  encerrarSessao,
  obterPerfil,
  redefinirSenha,
  registrarCliente,
  solicitarRedefinicao,
  verificarEmail,
} from "./service.js";
import { COOKIE_CSRF, COOKIE_SESSAO, definirCookie, limparCookie } from "../../shared/cookies.js";
import { booleano, email, objeto, senha, texto } from "../../shared/validate.js";

export const rotasAutenticacao = Router();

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

rotasAutenticacao.post("/registrar", async (req, res) => {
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

rotasAutenticacao.post("/login", async (req, res) => {
  const corpo = objeto(req.body);
  const dadosEmail = email(corpo.email);
  const senhaInformada = typeof corpo.senha === "string" ? corpo.senha : "";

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
  if (!req.usuario || !req.sessao) throw erroProibido("Sessao invalida.");
  const corpo = objeto(req.body);
  await concluirMfa(req.usuario.id, String(corpo.codigo ?? ""), { ip: req.ip });
  res.json({ ok: true });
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

rotasAutenticacao.post("/email/verificar", async (req, res) => {
  const corpo = objeto(req.body);
  const token = texto(corpo.token, "token", { min: 20, max: 200 });
  await verificarEmail(token, { ip: req.ip });
  res.json({ ok: true });
});

rotasAutenticacao.post("/senha/solicitar", async (req, res) => {
  const corpo = objeto(req.body);
  const dadosEmail = email(corpo.email);
  await solicitarRedefinicao(dadosEmail, { ip: req.ip });
  // Resposta identica exista ou nao a conta, para evitar enumeracao.
  res.status(202).json({
    mensagem: "Se o e-mail estiver cadastrado, enviaremos as instrucoes.",
  });
});

rotasAutenticacao.post("/senha/redefinir", async (req, res) => {
  const corpo = objeto(req.body);
  const token = texto(corpo.token, "token", { min: 20, max: 200 });
  const novaSenha = senha(corpo.senha);
  await redefinirSenha(token, novaSenha, { ip: req.ip });
  res.json({ ok: true });
});

// Apenas desenvolvimento/teste: inspeciona o "email" simulado.
if (!config.producao) {
  rotasAutenticacao.get("/dev/outbox", async (req, res) => {
    const mensagens = await lerOutbox();
    res.json({ mensagens: mensagens.map((m) => ({ ...m, link: m.link })) });
  });

  rotasAutenticacao.post("/dev/reenviar-verificacao", async (req, res) => {
    const corpo = objeto(req.body);
    const destino = email(corpo.email);
    await enviarEmail({
      para: destino,
      assunto: "Verificacao reenviada (simulado)",
      texto: "Reenvio solicitado em ambiente local.",
      link: `${config.appUrl}/verificar-email?token=exemplo-local`,
    });
    res.status(202).json({ ok: true });
  });
}

export function validarBooleano(valor, campo) {
  return booleano(valor, campo);
}

export { erroValidacao };
