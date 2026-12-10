import { config } from "../../src/config/index.js";

export function criarHttp(base) {
  const cookies = new Map();

  function guardarCookies(resposta) {
    for (const cookie of resposta.headers.getSetCookie?.() ?? []) {
      const [par] = cookie.split(";");
      const indice = par.indexOf("=");
      if (indice <= 0) continue;
      cookies.set(par.slice(0, indice), decodeURIComponent(par.slice(indice + 1)));
    }
  }

  function cabecalhos(extra = {}) {
    const comuns = { origin: config.appUrl };
    if (cookies.size > 0) {
      comuns.cookie = [...cookies]
        .map(([nome, valor]) => `${nome}=${encodeURIComponent(valor)}`)
        .join("; ");
    }
    const csrf = cookies.get("ciclo_csrf");
    if (csrf) comuns["x-csrf-token"] = csrf;
    return { ...comuns, ...extra };
  }

  async function pedir(metodo, caminho, corpo, opcoes = {}) {
    const headers = cabecalhos(opcoes.cabecalhos);
    if (corpo !== undefined) headers["content-type"] = "application/json";
    const resposta = await fetch(`${base}${caminho}`, {
      method: metodo,
      headers,
      body: corpo === undefined ? undefined : typeof corpo === "string" ? corpo : JSON.stringify(corpo),
    });
    guardarCookies(resposta);
    const texto = await resposta.text();
    let json = null;
    try {
      json = texto ? JSON.parse(texto) : null;
    } catch {
      json = texto;
    }
    return {
      status: resposta.status,
      corpo: json,
      headers: resposta.headers,
      cookies: Object.fromEntries(cookies),
    };
  }

  return {
    base,
    cookies,
    get: (caminho, opcoes) => pedir("GET", caminho, undefined, opcoes),
    post: (caminho, corpo, opcoes) => pedir("POST", caminho, corpo, opcoes),
    patch: (caminho, corpo, opcoes) => pedir("PATCH", caminho, corpo, opcoes),
    delete: (caminho, opcoes) => pedir("DELETE", caminho, undefined, opcoes),
    enviar: pedir,
    limparSessao() {
      cookies.clear();
    },
  };
}
