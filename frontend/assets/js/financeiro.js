// Funcoes puras do painel financeiro: montam a consulta a partir dos filtros e
// formatam periodo/eixo. Ficam fora de admin.js para serem testadas sem DOM.

function pad(numero) {
  return String(numero).padStart(2, "0");
}

function dataUTC(iso) {
  return new Date(`${iso}T12:00:00Z`);
}

// Mesmo fuso usado pelo backend: o "hoje" do painel não pode virar o dia/mês
// seguinte só porque a máquina do administrador está em outro fuso.
function partesHoje(agora = new Date()) {
  const partes = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(agora);
  const valor = (tipo) => Number(partes.find((parte) => parte.type === tipo).value);
  return { ano: valor("year"), mes: valor("month") };
}

export function estadoInicialFinanceiro(agora = new Date()) {
  const { ano, mes } = partesHoje(agora);
  const ultimoDia = new Date(ano, mes, 0).getDate();
  return {
    tipo: "mes",
    mes: `${ano}-${pad(mes)}`,
    trimestre: String(Math.floor((mes - 1) / 3) + 1),
    ano: String(ano),
    inicio: `${ano}-${pad(mes)}-01`,
    fim: `${ano}-${pad(mes)}-${pad(ultimoDia)}`,
  };
}

export function consultaFinanceira(estado) {
  const parametros = new URLSearchParams();
  parametros.set("periodo", estado.tipo);

  if (estado.tipo === "mes") {
    parametros.set("mes", estado.mes);
  } else if (estado.tipo === "trimestre") {
    parametros.set("ano", estado.ano);
    parametros.set("trimestre", estado.trimestre);
  } else if (estado.tipo === "ano") {
    parametros.set("ano", estado.ano);
  } else {
    parametros.set("inicio", estado.inicio);
    parametros.set("fim", estado.fim);
  }

  return `/api/admin/financeiro?${parametros.toString()}`;
}

export function descreverPeriodoFinanceiro(periodo) {
  const { tipo, inicio, fim } = periodo;

  if (tipo === "mes") {
    return new Intl.DateTimeFormat("pt-BR", {
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    }).format(dataUTC(inicio));
  }

  if (tipo === "trimestre") {
    const mes = Number(inicio.slice(5, 7));
    return `${Math.floor((mes - 1) / 3) + 1}º trimestre de ${inicio.slice(0, 4)}`;
  }

  if (tipo === "ano") {
    return inicio.slice(0, 4);
  }

  const formatar = (valor) =>
    new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC" }).format(dataUTC(valor));
  return `${formatar(inicio)} a ${formatar(fim)}`;
}

export function rotuloMesFinanceiro(mes) {
  const texto = new Intl.DateTimeFormat("pt-BR", {
    month: "short",
    year: "2-digit",
    timeZone: "UTC",
  })
    .format(dataUTC(`${mes}-01`))
    .replace(".", "");
  return texto;
}

export function formatarValorEixo(centavos) {
  const numero = Number(centavos);
  if (!Number.isSafeInteger(numero) || numero < 0) return "—";
  return (numero / 100).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
    notation: "compact",
    maximumFractionDigits: 1,
  });
}
