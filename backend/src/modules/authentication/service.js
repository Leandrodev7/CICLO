import { config } from "../../config/index.js";
import { consultar, comTransacao } from "../../shared/db.js";
import { enviarEmail } from "../../shared/mailer.js";
import { auditar } from "../audit/audit.js";
import {
  AppError,
  erroConflito,
  erroNaoAutenticado,
  erroValidacao,
} from "../../shared/errors.js";
import {
  gerarToken,
  hashSenha,
  sha256,
  verificarSenha,
  verificarTotp,
} from "../../shared/security.js";
import { liberarTentativaMfa, reservarTentativaMfa } from "../../shared/mfa-limit-store.js";
import { bloquearSessaoAtual, marcarSessaoMfa } from "./mfa-session.js";

const SEGUNDOS_SESSAO = 8 * 60 * 60;
const HASH_FICTICIO =
  "$argon2id$v=19$m=19456,t=2,p=1$c2FsdGZpeG8$7Vn0h0mZ3M0Yy3o0m0dYy3o0m0dYy3o0m0dYy3o0m0";

function agora() {
  return new Date();
}

function normalizar(usuario) {
  if (!usuario) return null;
  return {
    id: usuario.id,
    email: usuario.email,
    papel: usuario.papel,
    email_verificado: Boolean(usuario.email_verificado_em),
    mfa_habilitado: usuario.mfa_habilitado,
    trocar_senha: usuario.trocar_senha,
  };
}

export function erroSessaoInvalida() {
  return new AppError(403, "sessao_invalida", "Sessao invalida.");
}

export async function criarSessao(client, usuario, { ip, userAgent, mfaVerificado = true }) {
  const token = gerarToken();
  const csrf = gerarToken(24);
  const expiraEm = new Date(Date.now() + SEGUNDOS_SESSAO * 1000);

  await client.query(
    `INSERT INTO sessoes (usuario_id, token_hash, csrf_token, mfa_verificado, ip, user_agent, expira_em)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [usuario.id, sha256(token), csrf, mfaVerificado, ip ?? null, userAgent ?? null, expiraEm]
  );

  await client.query(
    `UPDATE sessoes SET revogada_em = now()
     WHERE usuario_id = $1 AND revogada_em IS NULL
       AND id NOT IN (
         SELECT id FROM sessoes WHERE usuario_id = $1 AND revogada_em IS NULL
         ORDER BY criada_em DESC LIMIT $2
       )`,
    [usuario.id, config.limites.sessoesPorUsuario]
  );

  return { token, csrf, expiraEm };
}

export async function registrarCliente({ email, senha, nomeCompleto, telefone }, contexto) {
  const resultado = await comTransacao(async (client) => {
    const existente = await client.query(
      "SELECT id FROM usuarios WHERE lower(email) = lower($1)",
      [email]
    );
    if (existente.rowCount > 0) {
      throw erroConflito("Este e-mail ja possui cadastro.");
    }

    const hash = await hashSenha(senha);
    const usuario = await client.query(
      `INSERT INTO usuarios (email, senha_hash, papel)
       VALUES ($1, $2, 'cliente')
       RETURNING id, email, papel, email_verificado_em, mfa_habilitado, trocar_senha`,
      [email, hash]
    );

    const cliente = await client.query(
      `INSERT INTO clientes (usuario_id, nome_completo, telefone)
       VALUES ($1, $2, $3)
       RETURNING id, nome_completo, telefone, situacao`,
      [usuario.rows[0].id, nomeCompleto, telefone ?? null]
    );

    const tokenVerificacao = gerarToken();
    await client.query(
      `INSERT INTO tokens_autenticacao (usuario_id, finalidade, token_hash, expira_em)
       VALUES ($1, 'verificar_email', $2, now() + interval '24 hours')`,
      [usuario.rows[0].id, sha256(tokenVerificacao)]
    );

    const sessao = await criarSessao(client, usuario.rows[0], contexto);

    await auditar(client, {
      atorUsuarioId: usuario.rows[0].id,
      atorPapel: "cliente",
      acao: "auth.conta.criada",
      entidadeTipo: "usuario",
      entidadeId: usuario.rows[0].id,
      metadados: { email },
      ip: contexto.ip,
    });

    return { usuario: usuario.rows[0], cliente: cliente.rows[0], sessao, tokenVerificacao };
  });

  await enviarEmail({
    para: email,
    assunto: "Confirme seu e-mail no CICLO",
    texto: "Confirme seu e-mail para concluir o cadastro.",
    link: `${config.appUrl}/verificar-email?token=${resultado.tokenVerificacao}`,
  });

  return {
    usuario: normalizar(resultado.usuario),
    cliente: resultado.cliente,
    sessao: resultado.sessao,
  };
}

export async function autenticarLogin({ email, senha }, contexto) {
  const { rows } = await consultar(
    `SELECT id, email, senha_hash, papel, email_verificado_em, mfa_habilitado,
            mfa_segredo, trocar_senha, desativado_em
     FROM usuarios WHERE lower(email) = lower($1)`,
    [email]
  );
  const usuario = rows[0];

  const senhaConfere = usuario
    ? await verificarSenha(usuario.senha_hash, senha)
    : await verificarSenha(HASH_FICTICIO, senha);

  if (!usuario || !senhaConfere || usuario.desativado_em) {
    return { ok: false };
  }

  const resultado = await comTransacao(async (client) => {
    const mfaPendente = usuario.papel === "admin" && usuario.mfa_habilitado;
    const sessao = await criarSessao(client, usuario, {
      ...contexto,
      mfaVerificado: !mfaPendente,
    });

    await auditar(client, {
      atorUsuarioId: usuario.id,
      atorPapel: usuario.papel,
      acao: "auth.login",
      entidadeTipo: "usuario",
      entidadeId: usuario.id,
      metadados: { mfa_pendente: mfaPendente },
      ip: contexto.ip,
    });

    return { sessao, mfaPendente };
  });

  return {
    ok: true,
    usuario: normalizar(usuario),
    sessao: resultado.sessao,
    mfaPendente: resultado.mfaPendente,
  };
}

// Executa toda a conclusao do MFA na mesma transacao: bloqueio da linha do
// usuario, leitura de mfa_ultimo_passo, validacao da sessao atual, reserva
// atomica da tentativa, verificacao do TOTP, consumo do passo, ativacao da
// sessao e liberacao do contador do usuario. O chamador controla COMMIT ou
// ROLLBACK, o que permite persistir o bloqueio mesmo quando o codigo falha.
export async function concluirMfaNaTransacao(client, { usuarioId, sessaoId, codigo, ip }) {
  // Ordem fixa de locks: usuario -> sessao -> limite do usuario -> limite do IP.
  const { rows } = await client.query(
    `SELECT id, email, papel, mfa_segredo, mfa_habilitado, mfa_ultimo_passo
     FROM usuarios WHERE id = $1 AND desativado_em IS NULL FOR UPDATE`,
    [usuarioId]
  );
  const usuario = rows[0];
  if (!usuario || !usuario.mfa_habilitado || !usuario.mfa_segredo) {
    throw erroValidacao("MFA nao esta habilitado para esta conta.", { mfa: "indisponivel" });
  }

  // Sessao invalida e verificada antes de consumir qualquer tentativa.
  const sessao = await bloquearSessaoAtual(client, { usuarioId, sessaoId });
  if (!sessao.ok) {
    throw erroSessaoInvalida();
  }

  // Reserva a tentativa antes de verificar o codigo. Assim duas requisicoes
  // concorrentes nao podem ultrapassar os limites por usuario e por IP.
  const reserva = await reservarTentativaMfa(client, usuarioId, ip);
  if (!reserva.permitido) {
    return {
      ok: false,
      motivo: "bloqueado",
      bloqueioIniciado: reserva.bloqueioIniciado,
      restante: reserva.restante,
    };
  }

  const passo = verificarTotp(usuario.mfa_segredo, codigo);
  if (passo === null) {
    // A reserva permanece contabilizada; o chamador confirma a transacao.
    return { ok: false, motivo: "codigo_invalido" };
  }
  if (usuario.mfa_ultimo_passo !== null && passo <= usuario.mfa_ultimo_passo) {
    return { ok: false, motivo: "codigo_reutilizado" };
  }

  const consumido = await client.query(
    `UPDATE usuarios SET mfa_ultimo_passo = $2
     WHERE id = $1 AND (mfa_ultimo_passo IS NULL OR mfa_ultimo_passo < $2)`,
    [usuario.id, passo]
  );
  if (consumido.rowCount !== 1) {
    // Outra transacao consumiu o mesmo passo enquanto esperavamos o lock.
    return { ok: false, motivo: "codigo_reutilizado" };
  }

  const ativacao = await marcarSessaoMfa(client, { usuarioId, sessaoId });
  if (!ativacao.ok) {
    throw erroSessaoInvalida();
  }

  await liberarTentativaMfa(client, usuarioId, ip);

  await auditar(client, {
    atorUsuarioId: usuario.id,
    atorPapel: usuario.papel,
    acao: "auth.mfa.concluido",
    entidadeTipo: "usuario",
    entidadeId: usuario.id,
    metadados: { sessao_id: sessaoId },
    ip,
  });

  return { ok: true, motivo: "concluido" };
}

export async function concluirMfa(usuarioId, sessaoId, codigo, contexto) {
  if (!usuarioId || !sessaoId) {
    throw erroSessaoInvalida();
  }

  return comTransacao((client) =>
    concluirMfaNaTransacao(client, {
      usuarioId,
      sessaoId,
      codigo,
      ip: contexto?.ip ?? null,
    })
  );
}

export async function encerrarSessao(sessaoId, usuarioId, contexto) {
  await comTransacao(async (client) => {
    await client.query(
      "UPDATE sessoes SET revogada_em = now() WHERE id = $1 AND usuario_id = $2 AND revogada_em IS NULL",
      [sessaoId, usuarioId]
    );
    await auditar(client, {
      atorUsuarioId: usuarioId,
      atorPapel: contexto.papel,
      acao: "auth.logout",
      entidadeTipo: "sessao",
      entidadeId: sessaoId,
      ip: contexto.ip,
    });
  });
}

export async function solicitarRedefinicao(email, contexto) {
  const { rows } = await consultar(
    "SELECT id, email, papel FROM usuarios WHERE lower(email) = lower($1) AND desativado_em IS NULL",
    [email]
  );
  const usuario = rows[0];
  if (!usuario) return { enviado: false };

  const token = gerarToken();
  await comTransacao(async (client) => {
    await client.query(
      `INSERT INTO tokens_autenticacao (usuario_id, finalidade, token_hash, expira_em)
       VALUES ($1, 'redefinir_senha', $2, now() + interval '30 minutes')`,
      [usuario.id, sha256(token)]
    );
    await auditar(client, {
      atorUsuarioId: usuario.id,
      atorPapel: usuario.papel,
      acao: "auth.senha.redefinicao_solicitada",
      entidadeTipo: "usuario",
      entidadeId: usuario.id,
      ip: contexto.ip,
    });
  });

  await enviarEmail({
    para: usuario.email,
    assunto: "Redefinicao de senha no CICLO",
    texto: "Use o link para definir uma nova senha. Ele expira em 30 minutos.",
    link: `${config.appUrl}/redefinir-senha?token=${token}`,
  });

  return { enviado: true };
}

export async function redefinirSenha(token, novaSenha, contexto) {
  const { rows } = await consultar(
    `SELECT t.id, t.usuario_id, u.email, u.papel
     FROM tokens_autenticacao t
     JOIN usuarios u ON u.id = t.usuario_id
     WHERE t.token_hash = $1 AND t.finalidade = 'redefinir_senha'
       AND t.usado_em IS NULL AND t.expira_em > now()`,
    [sha256(token)]
  );
  const registro = rows[0];
  if (!registro) {
    throw erroValidacao("Link invalido ou expirado.", { token: "invalido" });
  }

  const hash = await hashSenha(novaSenha);
  await comTransacao(async (client) => {
    await client.query("UPDATE usuarios SET senha_hash = $2, trocar_senha = false WHERE id = $1", [
      registro.usuario_id,
      hash,
    ]);
    await client.query("UPDATE tokens_autenticacao SET usado_em = now() WHERE id = $1", [
      registro.id,
    ]);
    await client.query(
      "UPDATE sessoes SET revogada_em = now() WHERE usuario_id = $1 AND revogada_em IS NULL",
      [registro.usuario_id]
    );
    await auditar(client, {
      atorUsuarioId: registro.usuario_id,
      atorPapel: registro.papel,
      acao: "auth.senha.redefinida",
      entidadeTipo: "usuario",
      entidadeId: registro.usuario_id,
      ip: contexto.ip,
    });
  });

  return { ok: true };
}

export async function verificarEmail(token, contexto) {
  const { rows } = await consultar(
    `SELECT t.id, t.usuario_id, u.papel
     FROM tokens_autenticacao t
     JOIN usuarios u ON u.id = t.usuario_id
     WHERE t.token_hash = $1 AND t.finalidade = 'verificar_email'
       AND t.usado_em IS NULL AND t.expira_em > now()`,
    [sha256(token)]
  );
  const registro = rows[0];
  if (!registro) {
    throw erroValidacao("Link de verificacao invalido ou expirado.", { token: "invalido" });
  }

  await comTransacao(async (client) => {
    await client.query("UPDATE usuarios SET email_verificado_em = now() WHERE id = $1", [
      registro.usuario_id,
    ]);
    await client.query("UPDATE tokens_autenticacao SET usado_em = now() WHERE id = $1", [
      registro.id,
    ]);
    await auditar(client, {
      atorUsuarioId: registro.usuario_id,
      atorPapel: registro.papel,
      acao: "auth.email.verificado",
      entidadeTipo: "usuario",
      entidadeId: registro.usuario_id,
      ip: contexto.ip,
    });
  });

  return { ok: true };
}

export async function obterPerfil(usuarioId) {
  const { rows } = await consultar(
    `SELECT u.id, u.email, u.papel, u.email_verificado_em, u.mfa_habilitado, u.trocar_senha,
            c.id AS cliente_id, c.nome_completo, c.telefone, c.documento, c.situacao
     FROM usuarios u
     LEFT JOIN clientes c ON c.usuario_id = u.id
     WHERE u.id = $1`,
    [usuarioId]
  );
  const linha = rows[0];
  if (!linha) throw erroNaoAutenticado();

  return {
    usuario: {
      id: linha.id,
      email: linha.email,
      papel: linha.papel,
      email_verificado: Boolean(linha.email_verificado_em),
      mfa_habilitado: linha.mfa_habilitado,
      trocar_senha: linha.trocar_senha,
    },
    cliente: linha.cliente_id
      ? {
          id: linha.cliente_id,
          nome_completo: linha.nome_completo,
          telefone: linha.telefone,
          documento: linha.documento,
          situacao: linha.situacao,
        }
      : null,
  };
}
