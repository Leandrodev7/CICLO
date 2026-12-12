import {
  api,
  descreverErro,
  esc,
  exigirSessao,
  formatarData,
  formatarMoeda,
  mostrarAviso,
  esconderAviso,
  ocuparBotao,
  parametroUrl,
  rotuloSituacao,
  tomSituacao,
} from "./api.js";

const usuarioNome = document.getElementById("usuario-nome");
const usuarioEmail = document.getElementById("usuario-email");
const botaoSair = document.getElementById("botao-sair");
const tituloSecao = document.getElementById("titulo-secao");
const descricaoSecao = document.getElementById("descricao-secao");
const avisoGlobal = document.getElementById("aviso-global");
const avisoVerificacao = document.getElementById("aviso-verificacao");
const resumoAssinatura = document.getElementById("resumo-assinatura");
const proximaCobranca = document.getElementById("proxima-cobranca");
const listaPlanos = document.getElementById("lista-planos");
const tabelaPagamentos = document.getElementById("tabela-pagamentos");
const perfilEmail = document.getElementById("perfil-email");
const perfilVerificacao = document.getElementById("perfil-verificacao");
const perfilCriado = document.getElementById("perfil-criado");
const perfilSituacao = document.getElementById("perfil-situacao");
const formPerfil = document.getElementById("form-perfil");
const campoNome = document.getElementById("perfil-nome");
const campoTelefone = document.getElementById("perfil-telefone");
const campoDocumento = document.getElementById("perfil-documento");
const avisoPerfil = document.getElementById("aviso-perfil");
const botaoSalvarPerfil = document.getElementById("botao-salvar-perfil");

const SECOES = {
  visao: {
    titulo: "Visão geral",
    descricao: "Sua assinatura, cobranças e dados cadastrais.",
    carregar: carregarVisao,
  },
  planos: {
    titulo: "Planos",
    descricao: "Escolha um plano. O valor contratado fica congelado na assinatura.",
    carregar: carregarPlanos,
  },
  pagamentos: {
    titulo: "Pagamentos",
    descricao: "Cada ciclo de cobrança possui seu próprio registro financeiro.",
    carregar: carregarPagamentos,
  },
  perfil: {
    titulo: "Perfil e dados",
    descricao: "Atualize apenas as informações permitidas ao cliente.",
    carregar: carregarPerfil,
  },
};

let perfil = null;

function htmlStatus(situacao) {
  return `<span class="status" data-tone="${esc(tomSituacao(situacao))}">${esc(
    rotuloSituacao(situacao)
  )}</span>`;
}

function periodo(inicio, fim) {
  return `${formatarData(inicio)} – ${formatarData(fim)}`;
}

function cicloTexto(periodicidade) {
  return periodicidade === "anual" ? "por ano" : "por mês";
}

function tratarErro(erro) {
  if (erro.status === 401) {
    window.location.replace("/entrar");
    return;
  }
  mostrarAviso(avisoGlobal, descreverErro(erro), "erro");
}

function ativar(nome, atualizarHash = true) {
  const chave = SECOES[nome] ? nome : "visao";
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

async function pagar(pagamentoId, botao) {
  if (botao) ocuparBotao(botao, true, "Abrindo…");
  try {
    const { checkout } = await api(`/api/pagamentos/${pagamentoId}/checkout`, {
      metodo: "POST",
    });
    window.location.href = checkout.url;
  } catch (erro) {
    if (botao) ocuparBotao(botao, false);
    tratarErro(erro);
  }
}

function renderizarResumo(assinatura) {
  if (!assinatura) {
    resumoAssinatura.innerHTML = `
      <div class="painel">
        <div class="vazio">
          <strong>Nenhuma assinatura em andamento</strong>
          Escolha um plano para começar. A contratação gera a primeira cobrança.
          <div class="acoes">
            <button class="btn btn-primario" type="button" data-acao="ir-planos">Ver planos</button>
          </div>
        </div>
      </div>`;
    resumoAssinatura
      .querySelector("[data-acao='ir-planos']")
      .addEventListener("click", () => ativar("planos"));
    return;
  }

  let notaPeriodo = "Renovação automática ao fim do período.";
  if (assinatura.situacao === "cancel_scheduled") {
    notaPeriodo = `Cancelamento agendado para ${formatarData(assinatura.periodo_fim)}.`;
  } else if (assinatura.situacao === "pending_checkout") {
    notaPeriodo = "Aguardando a confirmação do primeiro pagamento.";
  } else if (assinatura.situacao === "past_due") {
    notaPeriodo = "Regularize a cobrança em aberto para manter o acesso.";
  }

  const acoes = [];
  if (["pending_checkout", "past_due", "active"].includes(assinatura.situacao)) {
    acoes.push(
      `<button class="btn btn-perigo" type="button" data-acao="cancelar">Cancelar assinatura</button>`
    );
  }
  if (assinatura.pagamento_atual && ["pending", "overdue", "failed"].includes(assinatura.pagamento_atual.situacao)) {
    acoes.push(
      `<button class="btn btn-primario" type="button" data-acao="pagar">Pagar cobrança em aberto</button>`
    );
  }

  resumoAssinatura.innerHTML = `
    <div class="resumo-assinatura">
      <div class="bloco">
        <p class="rotulo">Assinatura</p>
        <p class="plano">${esc(assinatura.plano_nome)}</p>
        <p class="detalhe">${formatarMoeda(assinatura.preco_centavos)} ${cicloTexto(
    assinatura.periodicidade
  )}</p>
        <p class="detalhe">${htmlStatus(assinatura.situacao)}</p>
      </div>
      <div class="bloco">
        <p class="rotulo">Período atual</p>
        <p class="valor">${periodo(assinatura.periodo_inicio, assinatura.periodo_fim)}</p>
        <p class="detalhe">${esc(notaPeriodo)}</p>
      </div>
    </div>
    ${acoes.length ? `<div class="acoes">${acoes.join("")}</div>` : ""}`;

  resumoAssinatura
    .querySelector("[data-acao='cancelar']")
    ?.addEventListener("click", cancelarAssinatura);
  resumoAssinatura
    .querySelector("[data-acao='pagar']")
    ?.addEventListener("click", (evento) =>
      pagar(assinatura.pagamento_atual.id, evento.currentTarget)
    );
}

function renderizarProximaCobranca(assinatura) {
  const pagamento = assinatura?.pagamento_atual;
  const aberto =
    pagamento && ["pending", "overdue", "failed"].includes(pagamento.situacao);

  if (!aberto) {
    proximaCobranca.innerHTML = `<p class="vazio">Nenhuma cobrança em aberto.</p>`;
    return;
  }

  proximaCobranca.innerHTML = `
    <dl class="definicoes">
      <div class="item"><dt>Valor</dt><dd>${formatarMoeda(pagamento.valor_centavos)}</dd></div>
      <div class="item"><dt>Vencimento</dt><dd>${formatarData(pagamento.vencimento)}</dd></div>
      <div class="item"><dt>Período</dt><dd>${periodo(
        pagamento.periodo_inicio,
        pagamento.periodo_fim
      )}</dd></div>
      <div class="item"><dt>Situação</dt><dd>${htmlStatus(pagamento.situacao)}</dd></div>
    </dl>
    <div class="acoes">
      <button class="btn btn-primario" type="button" data-acao="pagar-cobranca">Pagar agora</button>
    </div>`;
  proximaCobranca
    .querySelector("[data-acao='pagar-cobranca']")
    .addEventListener("click", (evento) => pagar(pagamento.id, evento.currentTarget));
}

async function carregarVisao() {
  resumoAssinatura.innerHTML = `<div class="painel"><div class="vazio">Carregando assinatura…</div></div>`;
  proximaCobranca.innerHTML = `<p class="vazio">Carregando…</p>`;

  const { assinatura } = await api("/api/assinaturas/atual");
  renderizarResumo(assinatura);
  renderizarProximaCobranca(assinatura);
}

async function cancelarAssinatura() {
  const confirmado = window.confirm(
    "Cancelar a assinatura? Cobranças futuras serão canceladas e o acesso termina no fim do período."
  );
  if (!confirmado) return;

  try {
    const resposta = await api("/api/assinaturas/atual/cancelar", { metodo: "POST" });
    const mensagem = resposta.ja_agendado
      ? "O cancelamento já estava agendado."
      : resposta.assinatura.situacao === "canceled"
        ? "Assinatura cancelada e cobrança pendente encerrada."
        : `Cancelamento agendado para ${formatarData(resposta.assinatura.periodo_fim)}.`;
    mostrarAviso(avisoGlobal, mensagem, "sucesso");
    await carregarVisao();
  } catch (erro) {
    tratarErro(erro);
  }
}

async function contratar(planoId, nomePlano, botao) {
  const confirmado = window.confirm(
    `Contratar o plano "${nomePlano}"? A primeira cobrança será gerada agora.`
  );
  if (!confirmado) return;

  ocuparBotao(botao, true, "Contratando…");
  try {
    const resposta = await api("/api/assinaturas", {
      metodo: "POST",
      corpo: { plano_id: planoId },
    });
    if (resposta.checkout?.url) {
      window.location.href = resposta.checkout.url;
      return;
    }
    mostrarAviso(avisoGlobal, "Assinatura criada. Conclua a cobrança em aberto.", "sucesso");
    ativar("pagamentos");
  } catch (erro) {
    ocuparBotao(botao, false);
    if (erro.codigo === "email_nao_verificado") {
      mostrarAviso(
        avisoGlobal,
        "Confirme seu e-mail antes de contratar. Use o aviso no topo da página.",
        "atencao"
      );
      return;
    }
    tratarErro(erro);
  }
}

async function carregarPlanos() {
  listaPlanos.innerHTML = `<div class="vazio">Carregando planos…</div>`;

  const [{ planos }, { assinatura }] = await Promise.all([
    api("/api/planos"),
    api("/api/assinaturas/atual"),
  ]);

  if (planos.length === 0) {
    listaPlanos.innerHTML = `<div class="vazio"><strong>Nenhum plano disponível</strong>O administrador ainda não publicou planos ativos.</div>`;
    return;
  }

  const aberta = Boolean(assinatura);
  listaPlanos.innerHTML = planos
    .map(
      (plano) => `
      <div class="plano-item">
        <div>
          <p class="nome">${esc(plano.nome)}</p>
          <p class="desc">${esc(plano.descricao || "Sem descrição.")}</p>
        </div>
        <div>
          <p class="preco">${formatarMoeda(plano.preco_centavos)}</p>
          <p class="ciclo">${cicloTexto(plano.periodicidade)}</p>
          <div class="acao">
            <button class="btn ${aberta ? "" : "btn-primario"}" type="button"
              data-plano="${esc(plano.id)}" data-nome="${esc(plano.nome)}"
              ${aberta ? "disabled" : ""}>
              ${aberta ? "Assinatura em andamento" : "Contratar"}
            </button>
          </div>
        </div>
      </div>`
    )
    .join("");

  for (const botao of listaPlanos.querySelectorAll("button[data-plano]")) {
    botao.addEventListener("click", () =>
      contratar(botao.dataset.plano, botao.dataset.nome, botao)
    );
  }
}

function linhaPagamento(pagamento) {
  const podePagar = ["pending", "overdue", "failed"].includes(pagamento.situacao);
  const acao = podePagar
    ? `<button class="btn btn-pequeno btn-primario" type="button" data-pagar="${esc(
        pagamento.id
      )}">Pagar</button>`
    : "—";

  return `
    <tr>
      <td>${formatarData(pagamento.vencimento)}</td>
      <td>${esc(pagamento.plano_nome)}<span class="secundario">${
        pagamento.periodicidade === "anual" ? "Anual" : "Mensal"
      }</span></td>
      <td>${periodo(pagamento.periodo_inicio, pagamento.periodo_fim)}</td>
      <td>${htmlStatus(pagamento.situacao)}</td>
      <td class="numero">${formatarMoeda(pagamento.valor_centavos)}</td>
      <td class="agora">${acao}</td>
    </tr>`;
}

async function carregarPagamentos() {
  tabelaPagamentos.innerHTML = `<tr><td colspan="6" class="vazio">Carregando…</td></tr>`;
  const { pagamentos } = await api("/api/pagamentos");

  if (pagamentos.length === 0) {
    tabelaPagamentos.innerHTML = `<tr><td colspan="6" class="vazio"><strong>Nenhum pagamento registrado</strong>As cobranças aparecem aqui após a contratação de um plano.</td></tr>`;
    return;
  }

  tabelaPagamentos.innerHTML = pagamentos.map(linhaPagamento).join("");
}

tabelaPagamentos.addEventListener("click", (evento) => {
  const botao = evento.target.closest("button[data-pagar]");
  if (!botao) return;
  pagar(botao.dataset.pagar, botao);
});

async function carregarPerfil() {
  const { cliente } = await api("/api/clientes/me");
  campoNome.value = cliente.nome_completo ?? "";
  campoTelefone.value = cliente.telefone ?? "";
  campoDocumento.value = cliente.documento ?? "";

  perfilEmail.textContent = perfil.usuario.email;
  perfilVerificacao.textContent = perfil.usuario.email_verificado
    ? "Confirmado"
    : "Pendente de confirmação";
  perfilCriado.textContent = formatarData(cliente.criado_em);
  perfilSituacao.textContent = cliente.situacao === "ativo" ? "Ativo" : "Inativo";
}

formPerfil.addEventListener("submit", async (evento) => {
  evento.preventDefault();
  esconderAviso(avisoPerfil);

  const nome = campoNome.value.trim();
  if (nome.length < 3) {
    campoNome.setAttribute("aria-invalid", "true");
    mostrarAviso(avisoPerfil, "Informe seu nome completo (mínimo de 3 caracteres).", "erro");
    return;
  }
  campoNome.removeAttribute("aria-invalid");

  ocuparBotao(botaoSalvarPerfil, true, "Salvando…");
  try {
    const { cliente } = await api("/api/clientes/me", {
      metodo: "PATCH",
      corpo: {
        nome_completo: nome,
        telefone: campoTelefone.value.trim() || null,
        documento: campoDocumento.value.trim() || null,
      },
    });
    mostrarAviso(avisoPerfil, "Dados atualizados.", "sucesso");
    usuarioNome.textContent = cliente.nome_completo;
  } catch (erro) {
    if (erro.status === 401) {
      window.location.replace("/entrar");
      return;
    }
    mostrarAviso(avisoPerfil, descreverErro(erro), "erro");
  } finally {
    ocuparBotao(botaoSalvarPerfil, false);
  }
});

function renderizarAvisoVerificacao() {
  if (!perfil || perfil.usuario.email_verificado) {
    avisoVerificacao.classList.add("oculto");
    return;
  }
  avisoVerificacao.dataset.tipo = "atencao";
  avisoVerificacao.innerHTML = `
    <div>
      <strong>Confirme seu e-mail para contratar planos.</strong>
      <span data-orientacao-dev></span>
    </div>
    <button class="btn btn-pequeno" type="button" data-reenviar-verificacao>Reenviar verificação (ambiente local)</button>`;
  const orientacao = avisoVerificacao.querySelector("[data-orientacao-dev]");
  orientacao.textContent =
    "Em ambiente local, o link de verificação é gravado no servidor em .local-outbox/emails.jsonl. " +
    "Abra o link completo desse arquivo no navegador; por segurança, o token não é exposto pela interface.";
  avisoVerificacao.classList.remove("oculto");
  avisoVerificacao
    .querySelector("[data-reenviar-verificacao]")
    .addEventListener("click", (evento) => reenviarVerificacaoLocal(evento.currentTarget));
}

async function reenviarVerificacaoLocal(botao) {
  ocuparBotao(botao, true, "Enviando…");
  try {
    await api("/api/auth/dev/reenviar-verificacao", {
      metodo: "POST",
      corpo: { email: perfil.usuario.email },
    });
    mostrarAviso(
      avisoGlobal,
      "E-mail de verificação simulado gerado. Consulte .local-outbox/emails.jsonl no servidor local e abra o link de verificação.",
      "sucesso"
    );
  } catch (erro) {
    if (erro.status === 404) {
      mostrarAviso(
        avisoGlobal,
        "O reenvio automático não está disponível neste ambiente. Use o link de verificação recebido por e-mail.",
        "atencao"
      );
      return;
    }
    mostrarAviso(avisoGlobal, descreverErro(erro), "erro");
  } finally {
    botao.disabled = false;
    botao.textContent = "Reenviar verificação (ambiente local)";
  }
}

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
    perfil = await exigirSessao("cliente");
  } catch {
    return;
  }

  usuarioNome.textContent = perfil.cliente?.nome_completo ?? perfil.usuario.email;
  usuarioEmail.textContent = perfil.usuario.email;
  renderizarAvisoVerificacao();

  if (parametroUrl("novo") === "1") {
    mostrarAviso(
      avisoGlobal,
      "Conta criada. Confirme o e-mail para liberar a contratação de planos.",
      "sucesso"
    );
    history.replaceState(null, "", "/app");
  }

  const alvo = window.location.hash.slice(1);
  ativar(SECOES[alvo] ? alvo : "visao", false);
}

iniciar();
