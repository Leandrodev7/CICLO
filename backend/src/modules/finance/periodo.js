import { erroValidacao } from "../../shared/errors.js";

// O painel financeiro trabalha com periodos de calendario no fuso do produto.
// Toda a matematica aqui e feita em datas ISO (YYYY-MM-DD), sem aritmetica
// monetaria e sem depender do fuso do processo Node: o PostgreSQL converte as
// bordas para timestamptz usando o mesmo fuso configurado nas consultas.

export const FUSO_FINANCEIRO = "America/Sao_Paulo";

const ANO_MINIMO = 2000;
const ANO_MAXIMO = 2100;
const MAXIMO_MESES = 60;

const TIPOS = new Set(["mes", "trimestre", "ano", "personalizado"]);

function doisDigitos(numero) {
  return String(numero).padStart(2, "0");
}

function iso(ano, mes, dia) {
  return `${String(ano).padStart(4, "0")}-${doisDigitos(mes)}-${doisDigitos(dia)}`;
}

function ultimoDiaDoMes(ano, mes) {
  return new Date(Date.UTC(ano, mes, 0)).getUTCDate();
}

function valorTexto(valor, campo) {
  if (typeof valor !== "string" || valor.trim() === "") {
    throw erroValidacao("Periodo invalido.", { [campo]: "obrigatorio" });
  }
  return valor.trim();
}

function anoValido(valor, campo) {
  const texto = valorTexto(valor, campo);
  if (!/^\d{4}$/.test(texto)) {
    throw erroValidacao("Periodo invalido.", { [campo]: "ano com 4 digitos" });
  }
  const ano = Number(texto);
  if (ano < ANO_MINIMO || ano > ANO_MAXIMO) {
    throw erroValidacao("Periodo invalido.", {
      [campo]: `entre ${ANO_MINIMO} e ${ANO_MAXIMO}`,
    });
  }
  return ano;
}

function mesValido(valor, campo) {
  const texto = valorTexto(valor, campo);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(texto)) {
    throw erroValidacao("Periodo invalido.", { [campo]: "formato AAAA-MM" });
  }
  return { ano: Number(texto.slice(0, 4)), mes: Number(texto.slice(5, 7)) };
}

function dataValida(valor, campo) {
  const texto = valorTexto(valor, campo);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(texto)) {
    throw erroValidacao("Periodo invalido.", { [campo]: "formato AAAA-MM-DD" });
  }
  const ano = Number(texto.slice(0, 4));
  const mes = Number(texto.slice(5, 7));
  const dia = Number(texto.slice(8, 10));
  if (ano < ANO_MINIMO || ano > ANO_MAXIMO) {
    throw erroValidacao("Periodo invalido.", {
      [campo]: `entre ${ANO_MINIMO} e ${ANO_MAXIMO}`,
    });
  }
  if (mes < 1 || mes > 12 || dia < 1 || dia > ultimoDiaDoMes(ano, mes)) {
    throw erroValidacao("Periodo invalido.", { [campo]: "data inexistente" });
  }
  return texto;
}

function trimestreValido(valor, campo) {
  const texto = valorTexto(valor, campo);
  if (!/^[1-4]$/.test(texto)) {
    throw erroValidacao("Periodo invalido.", { [campo]: "entre 1 e 4" });
  }
  return Number(texto);
}

function mesesNoIntervalo(inicio, fim) {
  const [anoInicio, mesInicio] = inicio.split("-").map(Number);
  const [anoFim, mesFim] = fim.split("-").map(Number);
  return (anoFim - anoInicio) * 12 + (mesFim - mesInicio) + 1;
}

function hojeNoFuso(agora = new Date()) {
  // en-CA devolve exatamente AAAA-MM-DD.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: FUSO_FINANCEIRO,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(agora);
}

// Converte a query string em uma janela fechada [inicio, fim] de datas locais.
// A validacao e estrita: qualquer valor fora do formato, data inexistente,
// intervalo invertido ou janela maior que 60 meses e recusado com 422.
export function resolverPeriodo(query = {}, agora = new Date()) {
  const tipo = query.periodo === undefined ? "mes" : valorTexto(query.periodo, "periodo");
  if (!TIPOS.has(tipo)) {
    throw erroValidacao("Periodo invalido.", {
      periodo: "mes|trimestre|ano|personalizado",
    });
  }

  let inicio;
  let fim;

  if (tipo === "mes") {
    const referencia =
      query.mes === undefined ? hojeNoFuso(agora).slice(0, 7) : query.mes;
    const { ano, mes } = mesValido(referencia, "mes");
    inicio = iso(ano, mes, 1);
    fim = iso(ano, mes, ultimoDiaDoMes(ano, mes));
  } else if (tipo === "trimestre") {
    const ano = anoValido(
      query.ano === undefined ? hojeNoFuso(agora).slice(0, 4) : query.ano,
      "ano"
    );
    const trimestre = trimestreValido(
      query.trimestre === undefined
        ? String(Math.floor((Number(hojeNoFuso(agora).slice(5, 7)) - 1) / 3) + 1)
        : query.trimestre,
      "trimestre"
    );
    const mesInicial = (trimestre - 1) * 3 + 1;
    const mesFinal = trimestre * 3;
    inicio = iso(ano, mesInicial, 1);
    fim = iso(ano, mesFinal, ultimoDiaDoMes(ano, mesFinal));
  } else if (tipo === "ano") {
    const ano = anoValido(
      query.ano === undefined ? hojeNoFuso(agora).slice(0, 4) : query.ano,
      "ano"
    );
    inicio = iso(ano, 1, 1);
    fim = iso(ano, 12, 31);
  } else {
    inicio = dataValida(query.inicio, "inicio");
    fim = dataValida(query.fim, "fim");
    if (inicio > fim) {
      throw erroValidacao("Periodo invalido.", { fim: "anterior ao inicio" });
    }
  }

  const meses = mesesNoIntervalo(inicio, fim);
  if (meses > MAXIMO_MESES) {
    throw erroValidacao("Periodo invalido.", {
      periodo: `maximo de ${MAXIMO_MESES} meses`,
    });
  }

  return { tipo, inicio, fim, meses };
}
