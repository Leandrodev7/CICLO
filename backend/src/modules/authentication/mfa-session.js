import { sessaoValida } from "./session-validation.js";

export async function bloquearSessaoAtual(client, { usuarioId, sessaoId }) {
  const { rows } = await client.query(
    `SELECT id, usuario_id, revogada_em, expira_em
     FROM sessoes WHERE id = $1 FOR UPDATE`,
    [sessaoId]
  );

  const sessao = rows[0];
  return { ok: sessaoValida(sessao, usuarioId), sessao };
}

export async function marcarSessaoMfa(client, { usuarioId, sessaoId }) {
  const resultado = await client.query(
    `UPDATE sessoes SET mfa_verificado = true
     WHERE id = $1 AND usuario_id = $2 AND revogada_em IS NULL`,
    [sessaoId, usuarioId]
  );

  return { ok: resultado.rowCount === 1 };
}

// Mantem a interface anterior: valida a sessao e so entao a ativa.
export async function ativarSessaoMfa(client, { usuarioId, sessaoId }) {
  const bloqueio = await bloquearSessaoAtual(client, { usuarioId, sessaoId });
  if (!bloqueio.ok) return { ok: false };

  return marcarSessaoMfa(client, { usuarioId, sessaoId });
}
