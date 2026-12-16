const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

function analisarOrigem(valor) {
  try {
    const url = new URL(valor);
    if (!["http:", "https:"].includes(url.protocol)) return null;
    if (url.username || url.password) return null;
    return url;
  } catch {
    return null;
  }
}

// Em desenvolvimento, localhost, 127.0.0.1 e ::1 representam a mesma
// máquina. Cookies continuam limitados ao host usado pelo navegador. Em
// produção, somente a origem de APP_URL é aceita.
export function origemDaAplicacaoPermitida(origem, appUrl, producao = false) {
  if (!origem) return true;

  const solicitada = analisarOrigem(origem);
  const configurada = analisarOrigem(appUrl);
  if (!solicitada || !configurada) return false;
  if (solicitada.origin === configurada.origin) return true;
  if (producao) return false;

  return (
    solicitada.protocol === configurada.protocol &&
    solicitada.port === configurada.port &&
    LOOPBACK_HOSTS.has(solicitada.hostname) &&
    LOOPBACK_HOSTS.has(configurada.hostname)
  );
}