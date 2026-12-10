import { config } from "../config/index.js";

export const COOKIE_SESSAO = "ciclo_sid";
export const COOKIE_CSRF = "ciclo_csrf";

export function lerCookies(cabecalho = "") {
  const saida = {};
  for (const parte of String(cabecalho).split(";")) {
    const indice = parte.indexOf("=");
    if (indice <= 0) continue;
    const nome = parte.slice(0, indice).trim();
    const valor = parte.slice(indice + 1).trim();
    if (!nome) continue;
    try {
      saida[nome] = decodeURIComponent(valor);
    } catch {
      saida[nome] = valor;
    }
  }
  return saida;
}

export function serializarCookie(nome, valor, opcoes = {}) {
  const partes = [`${nome}=${encodeURIComponent(valor)}`];
  partes.push(`Path=${opcoes.path ?? "/"}`);
  if (opcoes.maxAge !== undefined) {
    partes.push(`Max-Age=${Math.floor(opcoes.maxAge / 1000)}`);
  }
  if (opcoes.httpOnly !== false) partes.push("HttpOnly");
  partes.push(`SameSite=${opcoes.sameSite ?? "Strict"}`);
  if (opcoes.secure ?? config.cookieSecure) partes.push("Secure");
  return partes.join("; ");
}

export function definirCookie(res, nome, valor, opcoes = {}) {
  res.append("Set-Cookie", serializarCookie(nome, valor, opcoes));
}

export function limparCookie(res, nome) {
  res.append(
    "Set-Cookie",
    serializarCookie(nome, "", { maxAge: 0, secure: config.cookieSecure })
  );
}
