const MENSAGENS_STATUS = {
  400: "A requisição não pôde ser interpretada.",
  401: "Sua sessão expirou. Entre novamente.",
  403: "Você não tem permissão para esta ação.",
  404: "Não encontramos o que você procura.",
  409: "A operação conflita com o estado atual.",
  422: "Confira os dados informados.",
  429: "Muitas tentativas. Aguarde um pouco.",
  502: "Falha de comunicação com o provedor simulado.",
  503: "Serviço temporariamente indisponível.",
};

export function lerCookie(nome) {
  const alvo = `${nome}=`;
  for (const parte of document.cookie.split(";")) {
    const limpo = parte.trim();
    if (limpo.startsWith(alvo)) {
      return decodeURIComponent(limpo.slice(alvo.length));
    }
  }
  return null;
}

export async function api(caminho, opcoes = {}) {
  const metodo = opcoes.metodo ?? "GET";
  const cabecalhos = { Accept: "application/json", ...(opcoes.cabecalhos ?? {}) };

  if (opcoes.corpo !== undefined) {
    cabecalhos["Content-Type"] = "application/json";
  }
  if (!["GET", "HEAD"].includes(metodo)) {
    const csrf = lerCookie("ciclo_csrf");
    if (csrf) cabecalhos["X-CSRF-Token"] = csrf;
  }

  let resposta;
  try {
    resposta = await fetch(caminho, {
      method: metodo,
      headers: cabecalhos,
      credentials: "same-origin",
      body: opcoes.corpo !== undefined ? JSON.stringify(opcoes.corpo) : undefined,
    });
  } catch {
    const erro = new Error("Não foi possível falar com o servidor. Verifique a conexão.");
    erro.status = 0;
    throw erro;
  }

  const tipo = resposta.headers.get("content-type") ?? "";
  const dados = tipo.includes("application/json")
    ? await resposta.json().catch(() => null)
    : null;

  if (!resposta.ok) {
    const erro = new Error(
      dados?.erro?.mensagem ?? MENSAGENS_STATUS[resposta.status] ?? "Não foi possível concluir a operação."
    );
    erro.status = resposta.status;
    erro.codigo = dados?.erro?.codigo ?? null;
    erro.campos = dados?.erro?.campos ?? null;
    throw erro;
  }
  return dados;
}

const NOMES_CAMPOS = {
  email: "E-mail",
  senha: "Senha",
  nome: "Nome",
  nome_completo: "Nome completo",
  telefone: "Telefone",
  documento: "Documento",
  preco_centavos: "Preço",
  periodicidade: "Periodicidade",
  plano_id: "Plano",
  token: "Token",
  codigo: "Código",
  resultado: "Resultado",
};

export function descreverErro(erro) {
  const campos = erro?.campos ? Object.entries(erro.campos) : [];
  if (campos.length === 0) return erro?.message ?? "Não foi possível concluir a operação.";
  const detalhes = campos
    .map(([campo, regra]) => `${NOMES_CAMPOS[campo] ?? campo}: ${regra}`)
    .join("; ");
  return `${erro.message} ${detalhes}.`;
}

export function formatarMoeda(centavos) {
  const numero = Number(centavos);
  if (!Number.isSafeInteger(numero) || numero < 0) return "—";
  return (numero / 100).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

export function formatarData(valor) {
  if (!valor) return "—";
  const texto = String(valor);
  const somenteData = /^\d{4}-\d{2}-\d{2}$/.test(texto);
  const data = somenteData ? new Date(`${texto}T12:00:00`) : new Date(texto);
  if (Number.isNaN(data.getTime())) return "—";
  return data.toLocaleDateString("pt-BR");
}

export function formatarDataHora(valor) {
  if (!valor) return "—";
  const data = new Date(valor);
  if (Number.isNaN(data.getTime())) return "—";
  return data.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

const SITUACOES = {
  pending_checkout: ["Aguardando pagamento", "info"],
  active: ["Ativa", "ok"],
  past_due: ["Em atraso", "erro"],
  cancel_scheduled: ["Cancelamento agendado", "aviso"],
  canceled: ["Cancelada", "neutro"],
  expired: ["Expirada", "neutro"],
  pending: ["Pendente", "info"],
  confirmed: ["Confirmado", "ok"],
  overdue: ["Vencido", "erro"],
  failed: ["Falhou", "erro"],
  refunded: ["Estornado", "aviso"],
  processing: ["Processando", "info"],
  processed: ["Processado", "ok"],
  ignored: ["Ignorado", "aviso"],
};

export function rotuloSituacao(situacao) {
  return SITUACOES[situacao]?.[0] ?? situacao ?? "—";
}

export function tomSituacao(situacao) {
  return SITUACOES[situacao]?.[1] ?? "neutro";
}

export function marcarStatus(elemento, situacao) {
  elemento.className = "status";
  elemento.dataset.tone = tomSituacao(situacao);
  elemento.textContent = rotuloSituacao(situacao);
  return elemento;
}

export function esc(valor) {
  return String(valor ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export async function exigirSessao(papel) {
  try {
    const perfil = await api("/api/auth/me");
    if (papel && perfil.usuario.papel !== papel) {
      window.location.replace(perfil.usuario.papel === "admin" ? "/admin" : "/app");
      throw new Error("redirecionando");
    }
    return perfil;
  } catch (erro) {
    if (erro.status === 401) {
      const retorno = encodeURIComponent(window.location.pathname + window.location.search);
      window.location.replace(`/entrar?retorno=${retorno}`);
    }
    throw erro;
  }
}

export function mostrarAviso(elemento, mensagem, tipo = "info") {
  if (!elemento) return;
  elemento.textContent = mensagem;
  elemento.dataset.tipo = tipo;
  elemento.classList.remove("oculto");
}

export function esconderAviso(elemento) {
  if (!elemento) return;
  elemento.textContent = "";
  elemento.classList.add("oculto");
}

export function ocuparBotao(botao, ocupado, texto = "Processando…") {
  if (!botao) return;
  if (ocupado) {
    botao.dataset.textoOriginal = botao.textContent;
    botao.disabled = true;
    botao.replaceChildren();
    const spinner = document.createElement("span");
    spinner.className = "spinner";
    spinner.setAttribute("aria-hidden", "true");
    botao.append(spinner, document.createTextNode(texto));
  } else {
    botao.disabled = false;
    botao.textContent = botao.dataset.textoOriginal ?? "Continuar";
  }
}

// Converte um valor monetario digitado pelo usuario (decimal textual) em
// centavos inteiros. Mesmas regras do backend (`shared/money.js`): no maximo
// duas casas decimais, sem sinal, sem expoente e sem formato ambiguo.
//
// Regras adicionais para digitacao em pt-BR:
// - aceita "." ou "," como separador decimal;
// - aceita separador de milhar apenas quando o agrupamento e inequivoco
//   ("1.234,56" e "1,234.56"). Valores como "1.234" ou "1,234" sao ambiguos
//   (milhar ou tres casas decimais) e sao recusados.
//
// Retorna Number.NaN para qualquer entrada invalida, sem arredondar.
const DECIMAL_SIMPLES = /^(\d+)(?:[.,](\d{1,2}))?$/;
// Milhar com "." (pt-BR) so e aceito com dois ou mais grupos, para nao
// confundir "1.234" (milhar ou tres casas decimais?) com um valor valido.
const MILHAR_PONTO = /^(\d{1,3}(?:\.\d{3}){2,})(?:,(\d{1,2}))?$/;
const MILHAR_PONTO_DECIMAL = /^(\d{1,3}(?:\.\d{3})+),(\d{1,2})$/;
const MILHAR_VIRGULA = /^(\d{1,3}(?:,\d{3}){2,})(?:\.(\d{1,2}))?$/;
const MILHAR_VIRGULA_DECIMAL = /^(\d{1,3}(?:,\d{3})+)\.(\d{1,2})$/;
const LIMITE_SEGURO_CENTAVOS = BigInt(Number.MAX_SAFE_INTEGER);

function textoDecimal(valor) {
  if (typeof valor === "string") return valor.trim();
  if (typeof valor === "number") {
    // String() devolve a representacao decimal mais curta, sem arredondar.
    // Expoentes (1e-7) e decimais longos sao recusados pelo padrao abaixo.
    return Number.isFinite(valor) ? String(valor) : null;
  }
  return null;
}

export function paraCentavos(valor) {
  const texto = textoDecimal(valor);
  if (texto === null || texto === "") return Number.NaN;

  let partes = DECIMAL_SIMPLES.exec(texto);
  let inteiros;
  let decimais = "";

  if (partes) {
    inteiros = partes[1];
    decimais = partes[2] ?? "";
  } else if ((partes = MILHAR_PONTO_DECIMAL.exec(texto))) {
    inteiros = partes[1].replaceAll(".", "");
    decimais = partes[2];
  } else if ((partes = MILHAR_VIRGULA_DECIMAL.exec(texto))) {
    inteiros = partes[1].replaceAll(",", "");
    decimais = partes[2];
  } else if ((partes = MILHAR_PONTO.exec(texto))) {
    inteiros = partes[1].replaceAll(".", "");
    decimais = partes[2] ?? "";
  } else if ((partes = MILHAR_VIRGULA.exec(texto))) {
    inteiros = partes[1].replaceAll(",", "");
    decimais = partes[2] ?? "";
  } else {
    return Number.NaN;
  }

  const centavos =
    BigInt(inteiros) * 100n + BigInt(decimais.padEnd(2, "0") || "0");
  if (centavos > LIMITE_SEGURO_CENTAVOS) return Number.NaN;
  return Number(centavos);
}

// Formata centavos inteiros como "1234,56" (sem separador de milhar), que e o
// formato usado no campo de preco do admin.
export function deCentavos(centavos) {
  const numero = Number(centavos);
  if (!Number.isSafeInteger(numero) || numero < 0) return "";
  const inteiros = Math.floor(numero / 100);
  const resto = String(numero % 100).padStart(2, "0");
  return `${inteiros},${resto}`;
}

export function parametroUrl(nome) {
  return new URLSearchParams(window.location.search).get(nome);
}
