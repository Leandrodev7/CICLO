export function sessaoValida(sessao, usuarioId, agora = new Date()) {
  if (!sessao || !usuarioId) return false;
  if (sessao.usuario_id !== usuarioId) return false;
  if (sessao.revogada_em) return false;

  const expiraEm = sessao.expira_em ? new Date(sessao.expira_em).getTime() : NaN;
  return Number.isFinite(expiraEm) && expiraEm > agora.getTime();
}
