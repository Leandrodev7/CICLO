import test, { after, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { iniciarServidor } from "../helpers/app.js";
import { criarHttp } from "../helpers/http.js";
import { limparBanco, consultar } from "../helpers/db.js";
import {
  criarAdminDireto,
  criarClienteDireto,
  criarPlanoDireto,
} from "../helpers/fixtures.js";
import { loginAdmin, loginCliente } from "../helpers/sessao.js";

let servidor;
let http;

before(async () => {
  servidor = await iniciarServidor();
  http = criarHttp(servidor.base);
});

beforeEach(async () => {
  await limparBanco();
  http.limparSessao();
});

after(async () => {
  await servidor.fechar();
});

function hojeSaoPaulo() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function deslocarDias(iso, dias) {
  const [ano, mes, dia] = iso.split("-").map(Number);
  const data = new Date(Date.UTC(ano, mes - 1, dia + dias, 12, 0, 0));
  return data.toISOString().slice(0, 10);
}

async function criarAssinatura({
  clienteId,
  plano,
  situacao = "active",
  periodoInicio,
  periodoFim,
}) {
  const { rows } = await consultar(
    `INSERT INTO assinaturas
       (cliente_id, plano_id, situacao, plano_nome, preco_centavos, periodicidade,
        periodo_inicio, periodo_fim, ativada_em)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now())
     RETURNING id`,
    [
      clienteId,
      plano.id,
      situacao,
      plano.nome,
      plano.preco_centavos,
      plano.periodicidade,
      periodoInicio,
      periodoFim,
    ]
  );
  return rows[0].id;
}

async function criarPagamento({
  clienteId,
  assinaturaId,
  valorCentavos,
  situacao,
  vencimento,
  periodoInicio,
  periodoFim,
  confirmadoEm = null,
  estornadoEm = null,
  canceladoEm = null,
  provedor = "simulator",
  idExterno = null,
}) {
  const { rows } = await consultar(
    `INSERT INTO pagamentos
       (cliente_id, assinatura_id, valor_centavos, situacao, vencimento,
        periodo_inicio, periodo_fim, confirmado_em, estornado_em, cancelado_em,
        provedor, id_externo)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
     RETURNING id`,
    [
      clienteId,
      assinaturaId,
      valorCentavos,
      situacao,
      vencimento,
      periodoInicio,
      periodoFim,
      confirmadoEm,
      estornadoEm,
      canceladoEm,
      provedor,
      idExterno,
    ]
  );
  return rows[0].id;
}

test("painel financeiro exige admin autenticado", async () => {
  const semSessao = await http.get("/api/admin/financeiro?periodo=mes&mes=2026-12");
  assert.equal(semSessao.status, 401);

  const cliente = await criarClienteDireto({ email: "cliente-fin@ciclo.local" });
  await loginCliente(http, cliente);
  const comoCliente = await http.get("/api/admin/financeiro?periodo=mes&mes=2026-12");
  assert.equal(comoCliente.status, 403);
  assert.equal(comoCliente.corpo.erro.codigo, "proibido");
});

test("calcula receita recebida, previsto, atrasado e ativos com dados reais", async () => {
  const admin = await criarAdminDireto({ email: "fin-admin@ciclo.local" });
  const clienteA = await criarClienteDireto({
    email: "fin-a@ciclo.local",
    nome: "Alice Financeiro",
  });
  const clienteB = await criarClienteDireto({
    email: "fin-b@ciclo.local",
    nome: "Bruno Financeiro",
  });
  const plano = await criarPlanoDireto({ nome: "Pro", precoCentavos: 4990 });

  const hoje = hojeSaoPaulo();
  const futuro = deslocarDias(hoje, 10);
  const passado = deslocarDias(hoje, -10);
  const amanha = deslocarDias(hoje, 1);
  const ontem = deslocarDias(hoje, -1);

  // Janela de 60 meses (limite do painel) que inclui as datas relativas a hoje.
  const inicio = "2025-01-01";
  const fim = "2029-12-31";

  const assinaturaAtiva = await criarAssinatura({
    clienteId: clienteA.clienteId,
    plano,
    situacao: "active",
    periodoInicio: "2025-01-01T00:00:00-03:00",
    periodoFim: "2031-01-01T00:00:00-03:00",
  });
  const assinaturaAgendada = await criarAssinatura({
    clienteId: clienteB.clienteId,
    plano,
    situacao: "cancel_scheduled",
    periodoInicio: "2025-01-01T00:00:00-03:00",
    periodoFim: "2031-01-01T00:00:00-03:00",
  });
  const assinaturaCancelada = await criarAssinatura({
    clienteId: clienteA.clienteId,
    plano,
    situacao: "canceled",
    periodoInicio: "2024-01-01T00:00:00-03:00",
    periodoFim: "2024-02-01T00:00:00-03:00",
  });
  const assinaturaExpirada = await criarAssinatura({
    clienteId: clienteB.clienteId,
    plano,
    situacao: "expired",
    periodoInicio: "2024-01-01T00:00:00-03:00",
    periodoFim: "2024-02-01T00:00:00-03:00",
  });

  // Confirmados: compõem a receita recebida.
  await criarPagamento({
    clienteId: clienteA.clienteId,
    assinaturaId: assinaturaAtiva,
    valorCentavos: 10050,
    situacao: "confirmed",
    vencimento: "2026-03-10",
    periodoInicio: "2026-03-01T00:00:00-03:00",
    periodoFim: "2026-04-01T00:00:00-03:00",
    confirmadoEm: "2026-03-10 09:00:00-03:00",
    idExterno: "rec_1",
  });
  await criarPagamento({
    clienteId: clienteB.clienteId,
    assinaturaId: assinaturaAgendada,
    valorCentavos: 4990,
    situacao: "confirmed",
    vencimento: "2026-04-10",
    periodoInicio: "2026-04-01T00:00:00-03:00",
    periodoFim: "2026-05-01T00:00:00-03:00",
    confirmadoEm: "2026-04-10 09:00:00-03:00",
    idExterno: "rec_2",
  });

  // A receber: pendente/overdue ainda não vencidos.
  await criarPagamento({
    clienteId: clienteA.clienteId,
    assinaturaId: assinaturaAtiva,
    valorCentavos: 2000,
    situacao: "pending",
    vencimento: futuro,
    periodoInicio: "2026-05-01T00:00:00-03:00",
    periodoFim: "2026-06-01T00:00:00-03:00",
    idExterno: "pend_futuro",
  });
  await criarPagamento({
    clienteId: clienteB.clienteId,
    assinaturaId: assinaturaAgendada,
    valorCentavos: 300,
    situacao: "overdue",
    vencimento: hoje, // vence hoje: ainda não é atrasado
    periodoInicio: "2026-05-01T00:00:00-03:00",
    periodoFim: "2026-06-01T00:00:00-03:00",
    idExterno: "pend_hoje",
  });

  // Atrasados: pendente/overdue com vencimento anterior a hoje.
  await criarPagamento({
    clienteId: clienteA.clienteId,
    assinaturaId: assinaturaAtiva,
    valorCentavos: 700,
    situacao: "pending",
    vencimento: passado,
    periodoInicio: "2026-02-01T00:00:00-03:00",
    periodoFim: "2026-03-01T00:00:00-03:00",
    idExterno: "atr_pending",
  });
  await criarPagamento({
    clienteId: clienteB.clienteId,
    assinaturaId: assinaturaAgendada,
    valorCentavos: 1300,
    situacao: "overdue",
    vencimento: ontem,
    periodoInicio: "2026-02-01T00:00:00-03:00",
    periodoFim: "2026-03-01T00:00:00-03:00",
    idExterno: "atr_overdue",
  });

  // Fora de qualquer indicador financeiro: canceled, refunded, failed.
  await criarPagamento({
    clienteId: clienteA.clienteId,
    assinaturaId: assinaturaAtiva,
    valorCentavos: 99999,
    situacao: "canceled",
    vencimento: amanha,
    periodoInicio: "2026-06-01T00:00:00-03:00",
    periodoFim: "2026-07-01T00:00:00-03:00",
    canceladoEm: "2026-06-01 10:00:00-03:00",
    idExterno: "ign_cancelado",
  });
  await criarPagamento({
    clienteId: clienteA.clienteId,
    assinaturaId: assinaturaCancelada,
    valorCentavos: 88888,
    situacao: "refunded",
    vencimento: "2026-03-11",
    periodoInicio: "2026-03-01T00:00:00-03:00",
    periodoFim: "2026-04-01T00:00:00-03:00",
    confirmadoEm: "2026-03-11 09:00:00-03:00",
    estornadoEm: "2026-03-12 09:00:00-03:00",
    idExterno: "ign_estornado",
  });
  await criarPagamento({
    clienteId: clienteB.clienteId,
    assinaturaId: assinaturaAgendada,
    valorCentavos: 77777,
    situacao: "failed",
    vencimento: amanha,
    periodoInicio: "2026-06-01T00:00:00-03:00",
    periodoFim: "2026-07-01T00:00:00-03:00",
    idExterno: "ign_failed",
  });

  await loginAdmin(http, admin);
  const resposta = await http.get(
    `/api/admin/financeiro?periodo=personalizado&inicio=${inicio}&fim=${fim}`
  );
  assert.equal(resposta.status, 200);

  // Valores em centavos inteiros, sem ponto flutuante.
  assert.deepEqual(resposta.corpo.indicadores, {
    receita_recebida_centavos: 15040, // 10050 + 4990
    valores_a_receber_centavos: 2300, // 2000 + 300 (vence hoje, ainda a receber)
    pagamentos_atrasados_centavos: 2000, // 700 + 1300
    assinaturas_ativas: 2, // active + cancel_scheduled; canceled/expired fora
  });

  // Isolamento: nenhum dado pessoal ou identificador de cliente na resposta.
  const corpo = JSON.stringify(resposta.corpo);
  const termos = [
    clienteA.email,
    clienteB.email,
    clienteA.clienteId,
    clienteB.clienteId,
    "Alice",
    "Bruno",
    "nome_completo",
    "documento",
    "telefone",
  ];
  for (const termo of termos) {
    assert.equal(corpo.includes(String(termo)), false, `não deveria expor: ${termo}`);
  }
});

test("respeita filtros mensal/anual e mostra meses sem movimentação", async () => {
  const admin = await criarAdminDireto({ email: "fin-filtro@ciclo.local" });
  const cliente = await criarClienteDireto({ email: "fin-filtro-cli@ciclo.local" });
  const plano = await criarPlanoDireto({ nome: "Mensal", precoCentavos: 1000 });
  const assinatura = await criarAssinatura({
    clienteId: cliente.clienteId,
    plano,
    situacao: "active",
    periodoInicio: "2025-12-01T00:00:00-03:00",
    periodoFim: "2027-01-01T00:00:00-03:00",
  });

  // Recebido em janeiro/2026.
  await criarPagamento({
    clienteId: cliente.clienteId,
    assinaturaId: assinatura,
    valorCentavos: 1000,
    situacao: "confirmed",
    vencimento: "2026-01-10",
    periodoInicio: "2026-01-01T00:00:00-03:00",
    periodoFim: "2026-02-01T00:00:00-03:00",
    confirmadoEm: "2026-01-10 10:00:00-03:00",
    idExterno: "jan",
  });
  // Recebido em março/2026 (fevereiro fica sem movimento).
  await criarPagamento({
    clienteId: cliente.clienteId,
    assinaturaId: assinatura,
    valorCentavos: 2500,
    situacao: "confirmed",
    vencimento: "2026-03-10",
    periodoInicio: "2026-03-01T00:00:00-03:00",
    periodoFim: "2026-04-01T00:00:00-03:00",
    confirmadoEm: "2026-03-10 10:00:00-03:00",
    idExterno: "mar",
  });
  // Recebido em 2025: não pode vazar para o filtro de 2026.
  await criarPagamento({
    clienteId: cliente.clienteId,
    assinaturaId: assinatura,
    valorCentavos: 999,
    situacao: "confirmed",
    vencimento: "2025-12-10",
    periodoInicio: "2025-12-01T00:00:00-03:00",
    periodoFim: "2026-01-01T00:00:00-03:00",
    confirmadoEm: "2025-12-10 10:00:00-03:00",
    idExterno: "dez25",
  });

  await loginAdmin(http, admin);

  const mes = await http.get("/api/admin/financeiro?periodo=mes&mes=2026-01");
  assert.equal(mes.status, 200);
  assert.equal(mes.corpo.indicadores.receita_recebida_centavos, 1000);
  assert.deepEqual(mes.corpo.serie, [
    { mes: "2026-01", recebido_centavos: 1000, previsto_centavos: 0 },
  ]);

  // Mudança de filtro para outro mês.
  const fev = await http.get("/api/admin/financeiro?periodo=mes&mes=2026-02");
  assert.equal(fev.status, 200);
  assert.equal(fev.corpo.indicadores.receita_recebida_centavos, 0);
  assert.deepEqual(fev.corpo.serie, [
    { mes: "2026-02", recebido_centavos: 0, previsto_centavos: 0 },
  ]);

  // Filtro anual: inclui meses sem movimentação e não inclui 2025.
  const ano = await http.get("/api/admin/financeiro?periodo=ano&ano=2026");
  assert.equal(ano.status, 200);
  assert.equal(ano.corpo.periodo.meses, 12);
  assert.equal(ano.corpo.indicadores.receita_recebida_centavos, 3500);
  assert.equal(ano.corpo.serie.length, 12);
  const porMes = new Map(ano.corpo.serie.map((item) => [item.mes, item]));
  assert.deepEqual(porMes.get("2026-01"), {
    mes: "2026-01",
    recebido_centavos: 1000,
    previsto_centavos: 0,
  });
  assert.deepEqual(porMes.get("2026-02"), {
    mes: "2026-02",
    recebido_centavos: 0,
    previsto_centavos: 0,
  });
  assert.deepEqual(porMes.get("2026-03"), {
    mes: "2026-03",
    recebido_centavos: 2500,
    previsto_centavos: 0,
  });
  assert.deepEqual(porMes.get("2026-12"), {
    mes: "2026-12",
    recebido_centavos: 0,
    previsto_centavos: 0,
  });
  assert.equal(porMes.has("2025-12"), false);
});

test("aceita trimestre/personalizado e recusa período inválido", async () => {
  const admin = await criarAdminDireto({ email: "fin-valid@ciclo.local" });
  await loginAdmin(http, admin);

  const trimestre = await http.get(
    "/api/admin/financeiro?periodo=trimestre&ano=2026&trimestre=1"
  );
  assert.equal(trimestre.status, 200);
  assert.deepEqual(trimestre.corpo.periodo, {
    tipo: "trimestre",
    inicio: "2026-01-01",
    fim: "2026-03-31",
    meses: 3,
  });
  assert.equal(trimestre.corpo.serie.length, 3);

  const personalizado = await http.get(
    "/api/admin/financeiro?periodo=personalizado&inicio=2026-02-10&fim=2026-04-05"
  );
  assert.equal(personalizado.status, 200);
  assert.deepEqual(personalizado.corpo.periodo, {
    tipo: "personalizado",
    inicio: "2026-02-10",
    fim: "2026-04-05",
    meses: 3,
  });

  const invalido = await http.get("/api/admin/financeiro?periodo=mes&mes=2026-99");
  assert.equal(invalido.status, 422);
  assert.equal(invalido.corpo.erro.codigo, "validacao");
});

test("bloqueia duplicidade por assinatura+período e soma centavos com exatidão", async () => {
  const admin = await criarAdminDireto({ email: "fin-dup@ciclo.local" });
  const cliente = await criarClienteDireto({ email: "fin-dup-cli@ciclo.local" });
  const plano = await criarPlanoDireto({ nome: "Exato", precoCentavos: 1 });
  const assinatura = await criarAssinatura({
    clienteId: cliente.clienteId,
    plano,
    situacao: "active",
    periodoInicio: "2025-12-01T00:00:00-03:00",
    periodoFim: "2027-01-01T00:00:00-03:00",
  });

  await criarPagamento({
    clienteId: cliente.clienteId,
    assinaturaId: assinatura,
    valorCentavos: 1,
    situacao: "confirmed",
    vencimento: "2026-07-10",
    periodoInicio: "2026-07-01T00:00:00-03:00",
    periodoFim: "2026-08-01T00:00:00-03:00",
    confirmadoEm: "2026-07-10 10:00:00-03:00",
    idExterno: "dup-1",
  });

  // Mesmo período da mesma assinatura: o banco recusa o segundo registro.
  await assert.rejects(
    () =>
      criarPagamento({
        clienteId: cliente.clienteId,
        assinaturaId: assinatura,
        valorCentavos: 1,
        situacao: "confirmed",
        vencimento: "2026-07-10",
        periodoInicio: "2026-07-01T00:00:00-03:00",
        periodoFim: "2026-08-01T00:00:00-03:00",
        confirmadoEm: "2026-07-10 11:00:00-03:00",
        idExterno: "dup-2",
      }),
    (erro) => erro?.code === "23505"
  );

  // Outro período válido soma exatamente em centavos.
  await criarPagamento({
    clienteId: cliente.clienteId,
    assinaturaId: assinatura,
    valorCentavos: 2,
    situacao: "confirmed",
    vencimento: "2026-08-10",
    periodoInicio: "2026-08-01T00:00:00-03:00",
    periodoFim: "2026-09-01T00:00:00-03:00",
    confirmadoEm: "2026-08-10 10:00:00-03:00",
    idExterno: "dup-3",
  });

  await loginAdmin(http, admin);
  const resposta = await http.get("/api/admin/financeiro?periodo=ano&ano=2026");
  assert.equal(resposta.status, 200);
  assert.equal(resposta.corpo.indicadores.receita_recebida_centavos, 3);
  const julho = resposta.corpo.serie.find((item) => item.mes === "2026-07");
  const agosto = resposta.corpo.serie.find((item) => item.mes === "2026-08");
  assert.equal(julho.recebido_centavos, 1);
  assert.equal(agosto.recebido_centavos, 2);
});

test("atribui confirmado_em ao dia correto no fuso de São Paulo", async () => {
  const admin = await criarAdminDireto({ email: "fin-tz@ciclo.local" });
  const cliente = await criarClienteDireto({ email: "fin-tz-cli@ciclo.local" });
  const plano = await criarPlanoDireto({ nome: "Fuso", precoCentavos: 100 });
  const assinatura = await criarAssinatura({
    clienteId: cliente.clienteId,
    plano,
    situacao: "active",
    periodoInicio: "2025-01-01T00:00:00-03:00",
    periodoFim: null,
  });

  async function pagamentoConfirmado(confirmadoEm, valor, periodoInicio, periodoFim) {
    await criarPagamento({
      clienteId: cliente.clienteId,
      assinaturaId: assinatura,
      valorCentavos: valor,
      situacao: "confirmed",
      vencimento: confirmadoEm.slice(0, 10),
      periodoInicio,
      periodoFim,
      confirmadoEm,
      idExterno: `tz-${valor}`,
    });
  }

  // Borda inicial: 00:00:00 de 01/03 em São Paulo conta; um segundo antes não.
  await pagamentoConfirmado(
    "2026-03-01 00:00:00-03:00",
    100,
    "2026-01-01T00:00:00-03:00",
    "2026-02-01T00:00:00-03:00"
  );
  await pagamentoConfirmado(
    "2026-02-28 23:59:59-03:00",
    200,
    "2026-02-01T00:00:00-03:00",
    "2026-03-01T00:00:00-03:00"
  );
  // Borda final: 23:59:59 de 31/03 conta; 00:00:00 de 01/04 não.
  await pagamentoConfirmado(
    "2026-03-31 23:59:59-03:00",
    400,
    "2026-03-01T00:00:00-03:00",
    "2026-04-01T00:00:00-03:00"
  );
  await pagamentoConfirmado(
    "2026-04-01 00:00:00-03:00",
    800,
    "2026-04-01T00:00:00-03:00",
    "2026-05-01T00:00:00-03:00"
  );

  await loginAdmin(http, admin);
  const resposta = await http.get(
    "/api/admin/financeiro?periodo=personalizado&inicio=2026-03-01&fim=2026-03-31"
  );
  assert.equal(resposta.status, 200);
  // Dado agregado e sensível: não pode ser armazenado em cache.
  assert.equal(resposta.headers.get("cache-control"), "no-store");
  assert.equal(resposta.corpo.indicadores.receita_recebida_centavos, 500);
  assert.deepEqual(resposta.corpo.serie, [
    { mes: "2026-03", recebido_centavos: 500, previsto_centavos: 0 },
  ]);
});

test("conta assinaturas pela vigência, inclusive sem data final", async () => {
  const admin = await criarAdminDireto({ email: "fin-vig@ciclo.local" });
  const plano = await criarPlanoDireto({ nome: "Vigencia", precoCentavos: 1000 });

  const casos = [
    { chave: "sem-fim", situacao: "active", inicio: "2025-01-01T00:00:00-03:00", fim: null },
    {
      chave: "ultimo-dia",
      situacao: "active",
      inicio: "2026-03-31T12:00:00-03:00",
      fim: null,
    },
    {
      chave: "depois",
      situacao: "active",
      inicio: "2026-04-01T00:00:00-03:00",
      fim: null,
    },
    {
      chave: "fim-inicio",
      situacao: "active",
      inicio: "2025-01-01T00:00:00-03:00",
      fim: "2026-03-01T00:00:00-03:00",
    },
    {
      chave: "cancel-agendado",
      situacao: "cancel_scheduled",
      inicio: "2025-01-01T00:00:00-03:00",
      fim: "2026-03-01T00:00:01-03:00",
    },
    {
      chave: "inadimplente",
      situacao: "past_due",
      inicio: "2025-01-01T00:00:00-03:00",
      fim: null,
    },
  ];

  for (const caso of casos) {
    const cliente = await criarClienteDireto({
      email: `fin-vig-${caso.chave}@ciclo.local`,
    });
    await criarAssinatura({
      clienteId: cliente.clienteId,
      plano,
      situacao: caso.situacao,
      periodoInicio: caso.inicio,
      periodoFim: caso.fim,
    });
  }

  await loginAdmin(http, admin);
  const resposta = await http.get(
    "/api/admin/financeiro?periodo=personalizado&inicio=2026-03-01&fim=2026-03-31"
  );
  assert.equal(resposta.status, 200);
  // sem-fim + ultimo-dia + cancel-agendado; depois (fora), fim-inicio (limite
  // exclusivo) e past_due (inadimplente, não ativo) ficam de fora.
  assert.equal(resposta.corpo.indicadores.assinaturas_ativas, 3);
});

test("soma da série fecha com os indicadores do período", async () => {
  const admin = await criarAdminDireto({ email: "fin-serie@ciclo.local" });
  const cliente = await criarClienteDireto({ email: "fin-serie-cli@ciclo.local" });
  const plano = await criarPlanoDireto({ nome: "Serie", precoCentavos: 100 });
  const assinatura = await criarAssinatura({
    clienteId: cliente.clienteId,
    plano,
    situacao: "active",
    periodoInicio: "2025-01-01T00:00:00-03:00",
    periodoFim: null,
  });

  const hoje = hojeSaoPaulo();
  const inicio = deslocarDias(hoje, -40);
  const fim = deslocarDias(hoje, 40);

  // Um recebimento confirmado dentro da janela.
  await criarPagamento({
    clienteId: cliente.clienteId,
    assinaturaId: assinatura,
    valorCentavos: 1234,
    situacao: "confirmed",
    vencimento: hoje,
    periodoInicio: "2025-01-01T00:00:00-03:00",
    periodoFim: "2025-02-01T00:00:00-03:00",
    confirmadoEm: `${hoje} 12:00:00-03:00`,
    idExterno: "serie-rec",
  });

  // Duas cobranças a vencer (111 + 333) e duas vencidas (222 + 444).
  const abertos = [
    ["pending", deslocarDias(hoje, 5), 111, "2025-02-01T00:00:00-03:00", "2025-03-01T00:00:00-03:00"],
    ["overdue", deslocarDias(hoje, 10), 333, "2025-03-01T00:00:00-03:00", "2025-04-01T00:00:00-03:00"],
    ["pending", deslocarDias(hoje, -5), 222, "2025-04-01T00:00:00-03:00", "2025-05-01T00:00:00-03:00"],
    ["overdue", deslocarDias(hoje, -10), 444, "2025-05-01T00:00:00-03:00", "2025-06-01T00:00:00-03:00"],
  ];
  for (const [situacao, vencimento, valor, periodoInicio, periodoFim] of abertos) {
    await criarPagamento({
      clienteId: cliente.clienteId,
      assinaturaId: assinatura,
      valorCentavos: valor,
      situacao,
      vencimento,
      periodoInicio,
      periodoFim,
      idExterno: `serie-${valor}`,
    });
  }

  await loginAdmin(http, admin);
  const resposta = await http.get(
    `/api/admin/financeiro?periodo=personalizado&inicio=${inicio}&fim=${fim}`
  );
  assert.equal(resposta.status, 200);

  const { indicadores, serie } = resposta.corpo;
  const somaRecebido = serie.reduce((total, mes) => total + mes.recebido_centavos, 0);
  const somaPrevisto = serie.reduce((total, mes) => total + mes.previsto_centavos, 0);

  assert.equal(indicadores.receita_recebida_centavos, 1234);
  assert.equal(
    somaRecebido,
    indicadores.receita_recebida_centavos,
    "soma da série recebida deve fechar com a receita"
  );
  assert.equal(indicadores.valores_a_receber_centavos, 444);
  assert.equal(indicadores.pagamentos_atrasados_centavos, 666);
  assert.equal(
    somaPrevisto,
    indicadores.valores_a_receber_centavos + indicadores.pagamentos_atrasados_centavos,
    "soma do previsto deve fechar com a receber + atrasado"
  );
});
