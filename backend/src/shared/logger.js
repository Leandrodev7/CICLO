const SENSIVEIS = /senha|password|token|secret|authorization|cookie|chave/i;

// Tokens de checkout trafegam no caminho (/api/checkout/<token>). Nao podem
// aparecer em log de acesso.
export function rotaSeguraParaLog(caminho) {
  return String(caminho).replace(/^(\/api\/checkout\/)[^/]+/, "$1[tokem]");
}

function limpar(valor) {
  if (valor === null || typeof valor !== "object") return valor;
  if (Array.isArray(valor)) return valor.map(limpar);
  const saida = {};
  for (const [chave, item] of Object.entries(valor)) {
    saida[chave] = SENSIVEIS.test(chave) ? "[redigido]" : limpar(item);
  }
  return saida;
}

function emitir(nivel, mensagem, contexto = {}) {
  const linha = {
    nivel,
    horario: new Date().toISOString(),
    mensagem,
    ...limpar(contexto),
  };
  const destino = nivel === "error" ? console.error : console.log;
  destino(JSON.stringify(linha));
}

export const logger = Object.freeze({
  info: (mensagem, contexto) => emitir("info", mensagem, contexto),
  warn: (mensagem, contexto) => emitir("warn", mensagem, contexto),
  error: (mensagem, contexto) => emitir("error", mensagem, contexto),
});
