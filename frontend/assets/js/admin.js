import {
  api,
  deCentavos,
  descreverErro,
  esc,
  exigirSessao,
  formatarData,
  formatarDataHora,
  formatarMoeda,
  mostrarAviso,
  esconderAviso,
  ocuparBotao,
  paraCentavos,
  rotuloSituacao,
  tomSituacao,
} from "./api.js";
import {
  consultaFinanceira,
  descreverPeriodoFinanceiro,
  estadoInicialFinanceiro,
  formatarValorEixo,
  rotuloMesFinanceiro,
} from "./financeiro.js";

const usuarioEmail = document.getElementById("usuario-email");
const botaoSair = document.getElementById("botao-sair");
const tituloSecao = document.getElementById("titulo-secao");
const descricaoSecao = document.getElementById("descricao-secao");
const avisoGlobal = document.getElementById("aviso-global");

const metricas = document.getElementById("metricas");
const botaoNovoPlano = document.getElementById("botao-novo-plano");
const tabelaPlanos = document.getElementById("tabela-planos");
const buscaClientes = document.getElementById("busca-clientes");
const atualizarClientes = document.getElementById("atualizar-clientes");
const tabelaClientes = document.getElementById("tabela-clientes");
const filtroAssinaturas = document.getElementById("filtro-assinaturas");
const atualizarAssinaturas = document.getElementById("atualizar-assinaturas");
const tabelaAssinaturas = document.getElementById("tabela-assinaturas");
const filtroPagamentos = document.getElementById("filtro-pagamentos");
const atualizarPagamentos = document.getElementById("atualizar-pagamentos");
const tabelaPagamentos = document.getElementById("tabela-pagamentos-admin");
const filtroEventos = document.getElementById("filtro-eventos");
const atualizarEventos = document.getElementById("atualizar-eventos");
const tabelaEventos = document.getElementById("tabela-eventos");
const atualizarAuditoria = document.getElementById("atualizar-auditoria");
const tabelaAuditoria = document.getElementById("tabela-auditoria");

const financeiroTipo = document.getElementById("financeiro-tipo");
const financeiroMes = document.getElementById("financeiro-mes");
const financeiroTrimestre = document.getElementById("financeiro-trimestre");
const financeiroAnoTrimestre = document.getElementById("financeiro-ano-trimestre");
const financeiroAno = document.getElementById("financeiro-ano");
const financeiroInicio = document.getElementById("financeiro-inicio");
const financeiroFim = document.getElementById("financeiro-fim");
const financeiroAplicar = document.getElementById("financeiro-aplicar");
const financeiroPeriodo = document.getElementById("financeiro-periodo");
const financeiroMetricas = document.getElementById("financeiro-metricas");
const financeiroGrafico = document.getElementById("financeiro-grafico");
const financeiroVazio = document.getElementById("financeiro-vazio");
const financeiroTabela = document.getElementById("financeiro-tabela");

const dialogo = document.getElementById("dialogo-plano");
const formPlano = document.getElementById("form-plano");
const avisoPlano = document.getElementById("aviso-plano");
const tituloDialogo = document.getElementById("titulo-dialogo-plano");
const planoId = document.getElementById("plano-id");
const planoNome = document.getElementById("plano-nome");
const planoDescricao = document.getElementById("plano-descricao");
const planoPreco = document.getElementById("plano-preco");
const planoPeriodicidade = document.getElementById("plano-periodicidade");
const planoSituacao = document.getElementById("plano-situacao");
const botaoSalvarPlano = document.getElementById("salvar-plano");
const botaoFecharPlano = document.getElementById("fechar-plano");
const botaoCancelarPlano = document.getElementById("cancelar-plano");

const SECOES = {
  indicadores: {
    titulo: "Indicadores",
    descricao: "Visão operacional de clientes, assinaturas e cobranças.",
    carregar: carregarIndicadores,
  },
  financeiro: {
    titulo: "Financeiro",
    descricao: "Receita recebida, valores em aberto e evolução mensal.",
    carregar: carregarFinanceiro,
  },
  planos: {
    titulo: "Planos",
    descricao: "Alterações de preço não afetam assinaturas já contratadas.",
    carregar: carregarPlanos,
  },
  clientes: {
    titulo: "Clientes",
    descricao: "Consulta de cadastros e assinatura vigente.",
    carregar: carregarClientes,
  },
  assinaturas: {
    titulo: "Assinaturas",
    descricao: "Cancelamentos são agendados para o fim do período, salvo checkout pendente.",
    carregar: carregarAssinaturas,
  },
  pagamentos: {
    titulo: "Pagamentos",
    descricao: "Estornos exigem pagamento confirmado e são processados por evento.",
    carregar: carregarPagamentos,
  },
  eventos: {
    titulo: "Eventos do provedor",
    descricao: "Fila persistente, com deduplicação, tentativas e reprocessamento.",
    carregar: carregarEventos,
  },
  auditoria: {
    titulo: "Auditoria",
    descricao: "Registros imutáveis das operações relevantes.",
    carregar: carregarAuditoria,
  },
};

let perfil = null;
let planosPorId = new Map();
let ultimaSerieFinanceira = [];

function htmlStatus(situacao) {
  return `<span class="status" data-tone="${esc(tomSituacao(situacao))}">${esc(
    rotuloSituacao(situacao)
  )}</span>`;
}

function seloAtivo(ativo) {
  return `<span class="status" data-tone="${ativo ? "ok" : "neutro"}">${
    ativo ? "Ativo" : "Inativo"
  }</span>`;
}

function periodo(inicio, fim) {
  return `${formatarData(inicio)} – ${formatarData(fim)}`;
}

function tratarErro(erro) {
  if (erro.status === 401) {
    window.location.replace("/entrar");
    return;
  }
  if (erro.codigo === "mfa_pendente") {
    window.location.replace("/entrar?mfa=1");
    return;
  }
  mostrarAviso(avisoGlobal, descreverErro(erro), "erro");
}

function ativar(nome, atualizarHash = true) {
  const chave = SECOES[nome] ? nome : "indicadores";
  for (const botao of document.querySelectorAll(".nav-link[data-secao]")) {
    if (botao.dataset.secao === chave) botao.setAttribute("aria-current", "page");
    else botao.removeAttribute("aria-current");
  }
  for (const painel of document.querySelectorAll("[data-painel]")) {
    painel.classList.toggle("oculto", painel.dataset.painel !== chave);
  }
  tituloSecao.textContent = SECOES[chave].titulo;
  descricaoSecao.textContent = SECOES[chave].descricao;
  if (atualizarHash) history.replaceState(null, "", `#${chave}`);
  esconderAviso(avisoGlobal);
  Promise.resolve(SECOES[chave].carregar()).catch(tratarErro);
}

function metrica(nome, valor, nota) {
  return `
    <div class="metrica">
      <p class="nome">${esc(nome)}</p>
      <p class="valor">${valor}</p>
      ${nota ? `<p class="nota">${esc(nota)}</p>` : ""}
    </div>`;
}

async function carregarIndicadores() {
  const dados = await api("/api/admin/pagamentos/indicadores");
  metricas.innerHTML = [
    metrica("Clientes ativos", String(dados.clientes_ativos), "Cadastros com situação ativa"),
    metrica("Assinaturas ativas", String(dados.assinaturas_ativas), "Inclui cancelamento agendado"),
    metrica("Inadimplentes", String(dados.assinaturas_inadimplentes), "Assinaturas em atraso"),
    metrica("Cobranças em aberto", String(dados.pagamentos_em_aberto), "Pendentes ou vencidas"),
    metrica("MRR", formatarMoeda(dados.mrr_centavos), "Receita recorrente mensal estimada"),
    metrica("Receita no mês", formatarMoeda(dados.receita_mes_centavos), "Pagamentos confirmados no mês"),
  ].join("");
}

function atualizarCamposFinanceiro() {
  const tipo = financeiroTipo.value;
  for (const campo of document.querySelectorAll("[data-campo-financeiro]")) {
    campo.classList.toggle("oculto", campo.dataset.campoFinanceiro !== tipo);
  }
}

function lerEstadoFinanceiro() {
  const tipo = financeiroTipo.value;
  return {
    tipo,
    mes: financeiroMes.value,
    trimestre: financeiroTrimestre.value,
    ano: tipo === "trimestre" ? financeiroAnoTrimestre.value : financeiroAno.value,
    inicio: financeiroInicio.value,
    fim: financeiroFim.value,
  };
}

function validarEstadoFinanceiro(estado) {
  if (estado.tipo === "mes" && !/^\d{4}-\d{2}$/.test(estado.mes)) {
    return "Informe o mês.";
  }
  if (estado.tipo === "trimestre" || estado.tipo === "ano") {
    if (!/^\d{4}$/.test(estado.ano) || Number(estado.ano) < 2000 || Number(estado.ano) > 2100) {
      return "Informe um ano entre 2000 e 2100.";
    }
  }
  if (estado.tipo === "personalizado") {
    if (!estado.inicio || !estado.fim) return "Informe a data inicial e a final.";
    if (estado.inicio > estado.fim) return "A data final deve ser posterior à inicial.";
  }
  return null;
}

// Escala do eixo com passo "redondo". Usada apenas para desenho: os valores
// financeiros exibidos vem sempre dos totais inteiros em centavos.
function passoDoEixoFinanceiro(maximoCentavos) {
  if (!(maximoCentavos >= 400)) return 100;
  const potencia = 10 ** Math.floor(Math.log10(maximoCentavos / 4));
  for (const fator of [1, 2, 5, 10]) {
    const passo = fator * potencia;
    if (passo * 4 >= maximoCentavos) return passo;
  }
  return potencia * 10;
}

function desenharGraficoFinanceiro(serie) {
  if (!Array.isArray(serie) || serie.length === 0) {
    financeiroGrafico.replaceChildren();
    return;
  }

  const margem = { topo: 18, direita: 20, baixo: 42, esquerda: 86 };
  const altura = 300;
  const meses = serie.length;
  // Largura acompanha o painel; meses suficientes para caber com folga é que
  // provocam rolagem horizontal (e não um canvas fixo maior que a tela).
  const disponivel = Math.max(320, financeiroGrafico.clientWidth || 760);
  const largura = Math.max(
    disponivel,
    margem.esquerda + margem.direita + meses * 56
  );
  const larguraArea = largura - margem.esquerda - margem.direita;
  const alturaArea = altura - margem.topo - margem.baixo;
  const maximo = Math.max(
    1,
    ...serie.map((mes) => Math.max(mes.recebido_centavos, mes.previsto_centavos))
  );
  const passo = passoDoEixoFinanceiro(maximo);
  const topo = passo * 4;
  const base = margem.topo + alturaArea;
  const escala = (valor) => (valor / topo) * alturaArea;
  const posicao = (valor) => Math.round((base - escala(valor)) * 10) / 10;
  const slot = larguraArea / meses;
  const larguraBarra = Math.min(22, slot * 0.3);

  const linhas = [];
  for (let indice = 0; indice <= 4; indice += 1) {
    const valor = passo * indice;
    const y = posicao(valor);
    linhas.push(
      `<line class="grafico-grade" x1="${margem.esquerda}" y1="${y}" x2="${
        largura - margem.direita
      }" y2="${y}" />`
    );
    linhas.push(
      `<text class="grafico-rotulo" x="${margem.esquerda - 10}" y="${
        y + 4
      }" text-anchor="end">${esc(formatarValorEixo(valor))}</text>`
    );
  }

  const barras = serie.map((mes, indice) => {
    const centro = margem.esquerda + slot * (indice + 0.5);
    const xRecebida = centro - larguraBarra - 1;
    const xPrevista = centro + 1;
    const alturaRecebida = escala(mes.recebido_centavos);
    const alturaPrevista = escala(mes.previsto_centavos);
    const rotulo = rotuloMesFinanceiro(mes.mes);
    const dica = `${rotulo}: recebida ${formatarMoeda(
      mes.recebido_centavos
    )}; prevista ${formatarMoeda(mes.previsto_centavos)}`;

    return `
      <g>
        <rect class="barra-recebida" x="${xRecebida}" y="${posicao(
      mes.recebido_centavos
    )}" width="${larguraBarra}" height="${Math.max(
      0,
      Math.round(alturaRecebida * 10) / 10
    )}" rx="1"><title>${esc(dica)}</title></rect>
        <rect class="barra-prevista" x="${xPrevista}" y="${posicao(
      mes.previsto_centavos
    )}" width="${larguraBarra}" height="${Math.max(
      0,
      Math.round(alturaPrevista * 10) / 10
    )}" rx="1"><title>${esc(dica)}</title></rect>
        <text class="grafico-mes" x="${centro}" y="${
      base + 22
    }" text-anchor="middle">${esc(rotulo)}</text>
      </g>`;
  });

  financeiroGrafico.innerHTML = `
    <svg class="grafico" viewBox="0 0 ${largura} ${altura}" width="${largura}" height="${altura}" aria-hidden="true" focusable="false">
      ${linhas.join("")}
      ${barras.join("")}
    </svg>`;
}

function renderizarFinanceiro(dados) {
  const indicadores = dados.indicadores;
  const previstoTotal =
    indicadores.valores_a_receber_centavos + indicadores.pagamentos_atrasados_centavos;

  financeiroMetricas.innerHTML = [
    metrica(
      "Receita recebida",
      formatarMoeda(indicadores.receita_recebida_centavos),
      "Pagamentos confirmados no período"
    ),
    metrica(
      "Valores a receber",
      formatarMoeda(indicadores.valores_a_receber_centavos),
      "Cobranças em aberto ainda não vencidas"
    ),
    metrica(
      "Atrasados no período",
      formatarMoeda(indicadores.pagamentos_atrasados_centavos),
      "Cobranças vencidas e não pagas"
    ),
    metrica(
      "Assinaturas ativas",
      String(indicadores.assinaturas_ativas),
      "Vigentes no período, incluindo cancelamento agendado"
    ),
  ].join("");

  const descricao = descreverPeriodoFinanceiro(dados.periodo);
  financeiroPeriodo.textContent = `${descricao} · ${
    dados.periodo.meses === 1 ? "1 mês" : `${dados.periodo.meses} meses`
  }`;

  desenharGraficoFinanceiro(dados.serie);
  ultimaSerieFinanceira = dados.serie;
  financeiroGrafico.setAttribute(
    "aria-label",
    `Gráfico de receita mensal de ${descricao}. Recebida: ${formatarMoeda(
      indicadores.receita_recebida_centavos
    )}. Prevista: ${formatarMoeda(previstoTotal)}.`
  );

  financeiroTabela.innerHTML = dados.serie
    .map(
      (mes) => `
      <tr>
        <td>${esc(rotuloMesFinanceiro(mes.mes))}</td>
        <td class="numero">${formatarMoeda(mes.recebido_centavos)}</td>
        <td class="numero">${formatarMoeda(mes.previsto_centavos)}</td>
      </tr>`
    )
    .join("");

  const semMovimento =
    indicadores.receita_recebida_centavos === 0 &&
    indicadores.valores_a_receber_centavos === 0 &&
    indicadores.pagamentos_atrasados_centavos === 0;
  financeiroVazio.classList.toggle("oculto", !semMovimento);
}

async function carregarFinanceiro() {
  const estado = lerEstadoFinanceiro();
  const problema = validarEstadoFinanceiro(estado);
  if (problema) {
    mostrarAviso(avisoGlobal, problema, "erro");
    return;
  }

  esconderAviso(avisoGlobal);
  financeiroPeriodo.textContent = "Carregando…";
  const dados = await api(consultaFinanceira(estado));
  renderizarFinanceiro(dados);
}

const estadoFinanceiroInicial = estadoInicialFinanceiro();
financeiroMes.value = estadoFinanceiroInicial.mes;
financeiroTrimestre.value = estadoFinanceiroInicial.trimestre;
financeiroAnoTrimestre.value = estadoFinanceiroInicial.ano;
financeiroAno.value = estadoFinanceiroInicial.ano;
financeiroInicio.value = estadoFinanceiroInicial.inicio;
financeiroFim.value = estadoFinanceiroInicial.fim;
atualizarCamposFinanceiro();

financeiroTipo.addEventListener("change", atualizarCamposFinanceiro);

financeiroAplicar.addEventListener("click", async () => {
  ocuparBotao(financeiroAplicar, true, "Aplicando…");
  try {
    await carregarFinanceiro();
  } catch (erro) {
    tratarErro(erro);
  } finally {
    ocuparBotao(financeiroAplicar, false);
  }
});

// Enter no último campo aplica o filtro, como em um formulário.
for (const campo of [
  financeiroMes,
  financeiroAnoTrimestre,
  financeiroAno,
  financeiroInicio,
  financeiroFim,
]) {
  campo.addEventListener("keydown", (evento) => {
    if (evento.key !== "Enter") return;
    evento.preventDefault();
    financeiroAplicar.click();
  });
}

window.addEventListener("resize", () => {
  if (ultimaSerieFinanceira.length > 0) {
    desenharGraficoFinanceiro(ultimaSerieFinanceira);
  }
});


async function carregarPlanos() {
  tabelaPlanos.innerHTML = `<tr><td colspan="6" class="vazio">Carregando…</td></tr>`;
  const { planos } = await api("/api/planos");
  planosPorId = new Map(planos.map((plano) => [plano.id, plano]));

  if (planos.length === 0) {
    tabelaPlanos.innerHTML = `<tr><td colspan="6" class="vazio"><strong>Nenhum plano cadastrado</strong>Crie o primeiro plano para permitir contratações.</td></tr>`;
    return;
  }

  tabelaPlanos.innerHTML = planos
    .map(
      (plano) => `
      <tr>
        <td>${esc(plano.nome)}<span class="secundario">${esc(
        plano.descricao || "Sem descrição."
      )}</span></td>
        <td>${plano.periodicidade === "anual" ? "Anual" : "Mensal"}</td>
        <td class="numero">${formatarMoeda(plano.preco_centavos)}</td>
        <td>${seloAtivo(plano.ativo)}</td>
        <td>${formatarDataHora(plano.atualizado_em ?? plano.criado_em)}</td>
        <td class="agora">
          <button class="btn btn-pequeno" type="button" data-editar-plano="${esc(
            plano.id
          )}">Editar</button>
        </td>
      </tr>`
    )
    .join("");
}

function abrirDialogo(plano) {
  formPlano.reset();
  esconderAviso(avisoPlano);
  planoId.value = plano?.id ?? "";
  tituloDialogo.textContent = plano ? "Editar plano" : "Novo plano";
  planoNome.value = plano?.nome ?? "";
  planoDescricao.value = plano?.descricao ?? "";
  planoPreco.value = plano ? deCentavos(plano.preco_centavos) : "49,00";
  planoPeriodicidade.value = plano?.periodicidade ?? "mensal";
  planoSituacao.value = plano?.ativo === false ? "inativo" : "ativo";
  dialogo.showModal();
  planoNome.focus();
}

botaoNovoPlano.addEventListener("click", () => abrirDialogo(null));
botaoFecharPlano.addEventListener("click", () => dialogo.close());
botaoCancelarPlano.addEventListener("click", () => dialogo.close());

tabelaPlanos.addEventListener("click", (evento) => {
  const botao = evento.target.closest("button[data-editar-plano]");
  if (!botao) return;
  abrirDialogo(planosPorId.get(botao.dataset.editarPlano));
});

formPlano.addEventListener("submit", async (evento) => {
  evento.preventDefault();
  esconderAviso(avisoPlano);

  const nome = planoNome.value.trim();
  const preco = paraCentavos(planoPreco.value);
  if (nome.length < 2) {
    mostrarAviso(avisoPlano, "Informe um nome com pelo menos 2 caracteres.", "erro");
    planoNome.focus();
    return;
  }
  if (!Number.isFinite(preco) || preco <= 0) {
    mostrarAviso(avisoPlano, "Informe um preço válido em reais.", "erro");
    planoPreco.focus();
    return;
  }

  const corpo = {
    nome,
    descricao: planoDescricao.value.trim(),
    preco_centavos: preco,
    periodicidade: planoPeriodicidade.value,
    ativo: planoSituacao.value === "ativo",
  };
  const id = planoId.value;

  ocuparBotao(botaoSalvarPlano, true, "Salvando…");
  try {
    if (id) {
      await api(`/api/admin/planos/${id}`, { metodo: "PATCH", corpo });
    } else {
      await api("/api/admin/planos", { metodo: "POST", corpo });
    }
    dialogo.close();
    mostrarAviso(avisoGlobal, id ? "Plano atualizado." : "Plano criado.", "sucesso");
    await carregarPlanos();
  } catch (erro) {
    mostrarAviso(avisoPlano, descreverErro(erro), "erro");
  } finally {
    ocuparBotao(botaoSalvarPlano, false);
  }
});

async function carregarClientes() {
  tabelaClientes.innerHTML = `<tr><td colspan="5" class="vazio">Carregando…</td></tr>`;
  const busca = buscaClientes.value.trim();
  const consulta = busca ? `?busca=${encodeURIComponent(busca)}&limite=100` : "?limite=100";
  const { clientes } = await api(`/api/admin/clientes${consulta}`);

  if (clientes.length === 0) {
    tabelaClientes.innerHTML = `<tr><td colspan="5" class="vazio"><strong>Nenhum cliente encontrado</strong>Ajuste a busca ou aguarde novos cadastros.</td></tr>`;
    return;
  }

  tabelaClientes.innerHTML = clientes
    .map(
      (cliente) => `
      <tr>
        <td>${esc(cliente.nome_completo)}<span class="secundario">${esc(
        cliente.email
      )}</span></td>
        <td>${esc(cliente.telefone || "—")}</td>
        <td>${
          cliente.plano_nome
            ? `${esc(cliente.plano_nome)}<span class="secundario">${esc(
                rotuloSituacao(cliente.assinatura_situacao)
              )}</span>`
            : `<span class="secundario">Sem assinatura</span>`
        }</td>
        <td>${seloAtivo(cliente.situacao === "ativo")}</td>
        <td>${formatarData(cliente.criado_em)}</td>
      </tr>`
    )
    .join("");
}

buscaClientes.addEventListener("keydown", (evento) => {
  if (evento.key === "Enter") {
    evento.preventDefault();
    carregarClientes().catch(tratarErro);
  }
});
atualizarClientes.addEventListener("click", () => carregarClientes().catch(tratarErro));

const ABERTAS = new Set(["pending_checkout", "active", "past_due"]);

async function carregarAssinaturas() {
  tabelaAssinaturas.innerHTML = `<tr><td colspan="6" class="vazio">Carregando…</td></tr>`;
  const situacao = filtroAssinaturas.value;
  const consulta = situacao
    ? `?situacao=${encodeURIComponent(situacao)}&limite=100`
    : "?limite=100";
  const { assinaturas } = await api(`/api/admin/assinaturas${consulta}`);

  if (assinaturas.length === 0) {
    tabelaAssinaturas.innerHTML = `<tr><td colspan="6" class="vazio"><strong>Nenhuma assinatura encontrada</strong>Ajuste o filtro de situação.</td></tr>`;
    return;
  }

  tabelaAssinaturas.innerHTML = assinaturas
    .map(
      (assinatura) => `
      <tr>
        <td>${esc(assinatura.nome_completo)}<span class="secundario">${esc(
        assinatura.email
      )}</span></td>
        <td>${esc(assinatura.plano_nome)}<span class="secundario">${
        assinatura.periodicidade === "anual" ? "Anual" : "Mensal"
      }</span></td>
        <td>${periodo(assinatura.periodo_inicio, assinatura.periodo_fim)}</td>
        <td>${htmlStatus(assinatura.situacao)}</td>
        <td class="numero">${formatarMoeda(assinatura.preco_centavos)}</td>
        <td class="agora">${
          ABERTAS.has(assinatura.situacao)
            ? `<button class="btn btn-pequeno btn-perigo" type="button" data-cancelar-assinatura="${esc(
                assinatura.id
              )}">Cancelar</button>`
            : "—"
        }</td>
      </tr>`
    )
    .join("");
}

filtroAssinaturas.addEventListener("change", () =>
  carregarAssinaturas().catch(tratarErro)
);
atualizarAssinaturas.addEventListener("click", () =>
  carregarAssinaturas().catch(tratarErro)
);

tabelaAssinaturas.addEventListener("click", async (evento) => {
  const botao = evento.target.closest("button[data-cancelar-assinatura]");
  if (!botao) return;
  if (!window.confirm("Cancelar esta assinatura? A ação respeita o fim do período.")) return;

  ocuparBotao(botao, true, "Cancelando…");
  try {
    await api(`/api/admin/assinaturas/${botao.dataset.cancelarAssinatura}/cancelar`, {
      metodo: "POST",
    });
    mostrarAviso(avisoGlobal, "Cancelamento registrado.", "sucesso");
    await carregarAssinaturas();
  } catch (erro) {
    ocuparBotao(botao, false);
    tratarErro(erro);
  }
});

async function carregarPagamentos() {
  tabelaPagamentos.innerHTML = `<tr><td colspan="6" class="vazio">Carregando…</td></tr>`;
  const situacao = filtroPagamentos.value;
  const consulta = situacao
    ? `?situacao=${encodeURIComponent(situacao)}&limite=100`
    : "?limite=100";
  const { pagamentos } = await api(`/api/admin/pagamentos${consulta}`);

  if (pagamentos.length === 0) {
    tabelaPagamentos.innerHTML = `<tr><td colspan="6" class="vazio"><strong>Nenhum pagamento encontrado</strong>Ajuste o filtro de situação.</td></tr>`;
    return;
  }

  tabelaPagamentos.innerHTML = pagamentos
    .map(
      (pagamento) => `
      <tr>
        <td>${esc(pagamento.nome_completo)}<span class="secundario">${esc(
        pagamento.email
      )}</span></td>
        <td>${esc(pagamento.plano_nome)}</td>
        <td>${formatarData(pagamento.vencimento)}</td>
        <td>${htmlStatus(pagamento.situacao)}</td>
        <td class="numero">${formatarMoeda(pagamento.valor_centavos)}</td>
        <td class="agora">${
          pagamento.situacao === "confirmed"
            ? `<button class="btn btn-pequeno btn-perigo" type="button" data-estornar="${esc(
                pagamento.id
              )}">Estornar</button>`
            : "—"
        }</td>
      </tr>`
    )
    .join("");
}

filtroPagamentos.addEventListener("change", () =>
  carregarPagamentos().catch(tratarErro)
);
atualizarPagamentos.addEventListener("click", () =>
  carregarPagamentos().catch(tratarErro)
);

tabelaPagamentos.addEventListener("click", async (evento) => {
  const botao = evento.target.closest("button[data-estornar]");
  if (!botao) return;
  if (!window.confirm("Solicitar o estorno deste pagamento? A assinatura será encerrada.")) {
    return;
  }

  ocuparBotao(botao, true, "Solicitando…");
  try {
    await api(`/api/admin/pagamentos/${botao.dataset.estornar}/estornar`, {
      metodo: "POST",
    });
    mostrarAviso(
      avisoGlobal,
      "Estorno solicitado. O evento será processado em instantes.",
      "sucesso"
    );
    window.setTimeout(() => carregarPagamentos().catch(tratarErro), 2500);
  } catch (erro) {
    ocuparBotao(botao, false);
    tratarErro(erro);
  }
});

async function carregarEventos() {
  tabelaEventos.innerHTML = `<tr><td colspan="6" class="vazio">Carregando…</td></tr>`;
  const situacao = filtroEventos.value;
  const consulta = situacao
    ? `?situacao=${encodeURIComponent(situacao)}&limite=100`
    : "?limite=100";
  const { eventos } = await api(`/api/admin/eventos${consulta}`);

  if (eventos.length === 0) {
    tabelaEventos.innerHTML = `<tr><td colspan="6" class="vazio"><strong>Nenhum evento encontrado</strong>Novos eventos aparecem assim que o provedor os envia.</td></tr>`;
    return;
  }

  tabelaEventos.innerHTML = eventos
    .map((evento) => {
      const reprocessavel = ["failed", "ignored", "processed"].includes(evento.situacao);
      const detalhe = evento.resultado || evento.ultimo_erro || "—";
      return `
      <tr>
        <td>${formatarDataHora(evento.recebido_em)}</td>
        <td>${esc(evento.tipo)}</td>
        <td>${htmlStatus(evento.situacao)}</td>
        <td class="numero">${Number(evento.tentativas ?? 0)}</td>
        <td class="truncar" title="${esc(detalhe)}">${esc(detalhe)}</td>
        <td class="agora">${
          reprocessavel
            ? `<button class="btn btn-pequeno" type="button" data-reprocessar="${esc(
                evento.id
              )}">Reprocessar</button>`
            : "—"
        }</td>
      </tr>`;
    })
    .join("");
}

filtroEventos.addEventListener("change", () => carregarEventos().catch(tratarErro));
atualizarEventos.addEventListener("click", () => carregarEventos().catch(tratarErro));

tabelaEventos.addEventListener("click", async (evento) => {
  const botao = evento.target.closest("button[data-reprocessar]");
  if (!botao) return;

  ocuparBotao(botao, true, "Enviando…");
  try {
    await api(`/api/admin/eventos/${botao.dataset.reprocessar}/reprocessar`, {
      metodo: "POST",
    });
    mostrarAviso(avisoGlobal, "Evento enviado para reprocessamento.", "sucesso");
    window.setTimeout(() => carregarEventos().catch(tratarErro), 2500);
  } catch (erro) {
    ocuparBotao(botao, false);
    tratarErro(erro);
  }
});

async function carregarAuditoria() {
  tabelaAuditoria.innerHTML = `<tr><td colspan="5" class="vazio">Carregando…</td></tr>`;
  const { registros } = await api("/api/admin/auditoria?limite=100");

  if (registros.length === 0) {
    tabelaAuditoria.innerHTML = `<tr><td colspan="5" class="vazio"><strong>Nenhum registro</strong>As operações relevantes aparecem aqui.</td></tr>`;
    return;
  }

  tabelaAuditoria.innerHTML = registros
    .map(
      (registro) => `
      <tr>
        <td>${formatarDataHora(registro.criado_em)}</td>
        <td>${esc(registro.ator_papel || "sistema")}${
        registro.ator_usuario_id
          ? `<span class="secundario">${esc(String(registro.ator_usuario_id).slice(0, 8))}</span>`
          : ""
      }</td>
        <td>${esc(registro.acao)}</td>
        <td>${esc(registro.entidade_tipo)}${
        registro.entidade_id
          ? `<span class="secundario">${esc(String(registro.entidade_id).slice(0, 8))}</span>`
          : ""
      }</td>
        <td>${esc(registro.ip || "—")}</td>
      </tr>`
    )
    .join("");
}

atualizarAuditoria.addEventListener("click", () =>
  carregarAuditoria().catch(tratarErro)
);

botaoSair.addEventListener("click", async () => {
  try {
    await api("/api/auth/logout", { metodo: "POST" });
  } catch {
    // Sessão pode já ter expirado.
  }
  window.location.replace("/entrar");
});

for (const botao of document.querySelectorAll(".nav-link[data-secao]")) {
  botao.addEventListener("click", () => ativar(botao.dataset.secao));
}

async function iniciar() {
  try {
    perfil = await exigirSessao("admin");
  } catch {
    return;
  }

  usuarioEmail.textContent = perfil.usuario.email;
  const alvo = window.location.hash.slice(1);
  ativar(SECOES[alvo] ? alvo : "indicadores", false);
}

iniciar();
