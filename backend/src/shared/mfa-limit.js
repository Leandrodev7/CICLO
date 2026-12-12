import { config } from "../config/index.js";

export function obterLimitesMfa() {
  return Object.freeze({
    porUsuario: config.limites.tentativasMfaPorUsuario,
    porIp: config.limites.tentativasMfaPorIp,
    janelaMs: config.limites.janelaMfaMs,
    bloqueioMs: config.limites.bloqueioMfaMs,
  });
}

// Compatibilidade para testes e importadores existentes.
export const LIMITES_MFA = obterLimitesMfa();

export function chavesMfa(usuarioId, ip) {
  return {
    usuario: `mfa:usuario:${usuarioId}`,
    ip: `mfa:ip:${ip ?? "desconhecido"}`,
  };
}

function horario(valor) {
  if (!valor) return NaN;
  return new Date(valor).getTime();
}

// Decide, de forma pura, o efeito de reservar uma tentativa antes de verificar
// o TOTP. Uma tentativa so e permitida enquanto o contador nao passar do
// limite; a que passaria e bloqueada sem ser verificada.
export function planejarTentativa(estado, agora, { limite, janelaMs, bloqueioMs }) {
  const atual = estado ?? {};
  const bloqueadoAte = horario(atual.bloqueado_ate);

  if (Number.isFinite(bloqueadoAte) && bloqueadoAte > agora) {
    const inicio = horario(atual.janela_inicio);
    return {
      permitido: false,
      iniciouBloqueio: false,
      restante: bloqueadoAte - agora,
      contador: Number(atual.contador ?? 0),
      janela_inicio: new Date(Number.isFinite(inicio) ? inicio : agora),
      bloqueado_ate: new Date(bloqueadoAte),
    };
  }

  const inicio = horario(atual.janela_inicio);
  const expirou = !Number.isFinite(inicio) || agora - inicio >= janelaMs;
  const contador = (expirou ? 0 : Number(atual.contador ?? 0)) + 1;
  const janelaInicio = expirou ? agora : inicio;

  if (contador > limite) {
    return {
      permitido: false,
      iniciouBloqueio: true,
      restante: bloqueioMs,
      contador,
      janela_inicio: new Date(janelaInicio),
      bloqueado_ate: new Date(agora + bloqueioMs),
    };
  }

  return {
    permitido: true,
    iniciouBloqueio: false,
    restante: 0,
    contador,
    janela_inicio: new Date(janelaInicio),
    bloqueado_ate: null,
  };
}

export function restanteBloqueio(estado, agora = Date.now()) {
  const bloqueadoAte = horario(estado?.bloqueado_ate);
  return Number.isFinite(bloqueadoAte) && bloqueadoAte > agora ? bloqueadoAte - agora : 0;
}
