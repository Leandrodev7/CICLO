import {
  api,
  descreverErro,
  formatarData,
  formatarMoeda,
  mostrarAviso,
  esconderAviso,
  ocuparBotao,
  parametroUrl,
  rotuloSituacao,
  tomSituacao,
} from "./api.js";

const aviso = document.getElementById("aviso");
const carregando = document.getElementById("carregando");
const conteudo = document.getElementById("conteudo");
const valor = document.getElementById("valor");
const plano = document.getElementById("plano");
const linhas = document.getElementById("linhas");
const simulador = document.getElementById("simulador");
const acoesSimulador = document.getElementById("acoes-simulador");
const acoesFinais = document.getElementById("acoes-finais");

const token = parametroUrl("token");
let situacaoAtual = null;

const RESULTADOS_ABERTOS = [
  ["aprovado", "Aprovar pagamento", "primario"],
  ["recusado", "Recusar pagamento", "perigo"],
  ["pendente", "Manter pendente", "neutro"],
  ["vencido", "Marcar como vencido", "neutro"],
  ["cancelado", "Cancelar cobrança", "perigo"],
  ["falha_comunicacao", "Simular falha de rede", "neutro"],
];

const MENSAGENS_ESTADO = {
  confirmed: ["Pagamento confirmado. A assinatura foi ativada.", "sucesso"],
  refunded: ["Pagamento estornado. A assinatura foi encerrada.", "atencao"],
  canceled: ["Cobrança cancelada.", "atencao"],
  failed: ["Pagamento recusado. A cobrança permanece em aberto.", "erro"],
  overdue: ["Cobrança marcada como vencida.", "atencao"],
  pending: ["Cobrança pendente, aguardando pagamento.", "info"],
};

const aguardar = (ms) => new Promise((resolver) => window.setTimeout(resolver, ms));

function adicionarLinha(chave, texto) {
  const linha = document.createElement("div");
  linha.className = "checkout-linha";
  const nome = document.createElement("span");
  nome.className = "chave";
  nome.textContent = chave;
  const conteudoLinha = document.createElement("span");
  conteudoLinha.className = "valor";
  conteudoLinha.textContent = texto;
  linha.append(nome, conteudoLinha);
  linhas.append(linha);
}

function adicionarLinhaStatus(situacao) {
  const linha = document.createElement("div");
  linha.className = "checkout-linha";
  const nome = document.createElement("span");
  nome.className = "chave";
  nome.textContent = "Situação";
  const conteudoLinha = document.createElement("span");
  conteudoLinha.className = "valor";
  const selo = document.createElement("span");
  selo.className = "status";
  selo.dataset.tone = tomSituacao(situacao);
  selo.textContent = rotuloSituacao(situacao);
  conteudoLinha.append(selo);
  linha.append(nome, conteudoLinha);
  linhas.append(linha);
}

function criarBotaoSimulador([resultado, texto, estilo], bloqueado) {
  const botao = document.createElement("button");
  botao.type = "button";
  botao.className = estilo === "primario" ? "btn btn-primario" : estilo === "perigo" ? "btn btn-perigo" : "btn";
  botao.textContent = texto;
  botao.disabled = bloqueado;
  botao.addEventListener("click", () => simular(resultado, botao));
  return botao;
}

function renderizarSimulador(habilitado, situacao) {
  acoesSimulador.replaceChildren();

  if (!habilitado) {
    simulador.classList.add("oculto");
    acoesFinais.classList.remove("oculto");
    return;
  }

  if (situacao === "confirmed") {
    simulador.classList.remove("oculto");
    const titulo = simulador.querySelector("h3");
    if (titulo) titulo.textContent = "Estorno simulado";
    acoesSimulador.append(
      criarBotaoSimulador(["estornado", "Estornar pagamento", "perigo"], false)
    );
    acoesFinais.classList.remove("oculto");
    return;
  }

  if (["pending", "overdue", "failed"].includes(situacao)) {
    simulador.classList.remove("oculto");
    const titulo = simulador.querySelector("h3");
    if (titulo) titulo.textContent = "Simulador de pagamentos";
    for (const resultado of RESULTADOS_ABERTOS) {
      acoesSimulador.append(criarBotaoSimulador(resultado, false));
    }
    acoesFinais.classList.add("oculto");
    return;
  }

  simulador.classList.add("oculto");
  acoesFinais.classList.remove("oculto");
}

function renderizar(dados) {
  situacaoAtual = dados.pagamento.situacao;

  carregando.classList.add("oculto");
  conteudo.classList.remove("oculto");

  valor.textContent = formatarMoeda(dados.pagamento.valor_centavos);
  plano.textContent = `${dados.pagamento.plano_nome} · cobrança ${dados.pagamento.periodicidade}`;

  linhas.replaceChildren();
  adicionarLinha("Cliente", dados.cliente.nome);
  adicionarLinha("Plano", dados.pagamento.plano_nome);
  adicionarLinha("Vencimento", formatarData(dados.pagamento.vencimento));
  adicionarLinha(
    "Periodicidade",
    dados.pagamento.periodicidade === "anual" ? "Anual" : "Mensal"
  );
  adicionarLinhaStatus(dados.pagamento.situacao);

  // Token de uso unico: depois de consumido, o simulador nao oferece novas
  // acoes; o cliente volta a area da conta para gerar outro checkout.
  renderizarSimulador(
    Boolean(dados.simulador) && !dados.token_usado,
    dados.pagamento.situacao
  );
}

async function carregar() {
  const resposta = await api(`/api/checkout/${encodeURIComponent(token)}`);
  renderizar(resposta);
  return resposta;
}

async function aguardarAtualizacao(situacaoAnterior) {
  for (let tentativa = 0; tentativa < 8; tentativa += 1) {
    await aguardar(1200);
    const resposta = await api(`/api/checkout/${encodeURIComponent(token)}`);
    if (resposta.pagamento.situacao !== situacaoAnterior) {
      renderizar(resposta);
      return true;
    }
  }
  return false;
}

async function simular(resultado, botao) {
  esconderAviso(aviso);
  const anterior = situacaoAtual;
  for (const outro of acoesSimulador.querySelectorAll("button")) outro.disabled = true;
  ocuparBotao(botao, true, "Enviando…");

  try {
    await api(`/api/checkout/${encodeURIComponent(token)}/simular`, {
      metodo: "POST",
      corpo: { resultado },
    });
    mostrarAviso(
      aviso,
      "Evento registrado no servidor. Aguardando o processamento da fila…",
      "info"
    );

    const mudou = await aguardarAtualizacao(anterior);
    if (mudou) {
      const [mensagem, tipo] = MENSAGENS_ESTADO[situacaoAtual] ?? [
        "Estado atualizado.",
        "info",
      ];
      mostrarAviso(aviso, mensagem, tipo);
    } else {
      mostrarAviso(
        aviso,
        "O evento foi registrado. A confirmação pode levar alguns segundos; recarregue a página para conferir.",
        "atencao"
      );
      tentarRenderizarAtual();
    }
  } catch (erro) {
    mostrarAviso(aviso, descreverErro(erro), "erro");
    tentarRenderizarAtual();
  }
}

async function tentarRenderizarAtual() {
  try {
    const resposta = await api(`/api/checkout/${encodeURIComponent(token)}`);
    renderizar(resposta);
  } catch {
    // Mantém o estado já exibido.
  }
}

async function iniciar() {
  if (!token) {
    carregando.classList.add("oculto");
    mostrarAviso(aviso, "Link de checkout incompleto. Volte à sua conta e gere a cobrança novamente.", "erro");
    acoesFinais.classList.remove("oculto");
    return;
  }

  try {
    await carregar();
    const mensagem = MENSAGENS_ESTADO[situacaoAtual];
    if (mensagem && situacaoAtual !== "pending") {
      mostrarAviso(aviso, ...mensagem);
    }
  } catch (erro) {
    carregando.classList.add("oculto");
    mostrarAviso(aviso, descreverErro(erro), "erro");
    acoesFinais.classList.remove("oculto");
  }
}

iniciar();
