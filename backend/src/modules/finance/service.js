import { consultar } from "../../shared/db.js";
import { FUSO_FINANCEIRO } from "./periodo.js";

// Regras de calculo (todas expressas em centavos inteiros):
// - receita recebida: somente pagamentos com situacao 'confirmed'. Um estorno
//   muda a situacao para 'refunded' e, portanto, deixa de compor a receita.
// - valores a receber: pagamentos 'pending'/'overdue' cujo vencimento ainda nao
//   passou (>= hoje no fuso do produto).
// - pagamentos atrasados: pagamentos 'pending'/'overdue' com vencimento
//   anterior a hoje. Os dois conjuntos sao disjuntos e nao somam duas vezes.
// - previsto no grafico: 'pending'/'overdue' agrupados pelo vencimento.
// - assinaturas ativas: 'active'/'cancel_scheduled' com vigencia que cruza a
//   janela selecionada.
//
// A agregacao acontece no PostgreSQL (SUM de bigint e exato). O Node apenas
// converte o total para Number depois de validar que ele e um inteiro seguro;
// nenhuma multiplicacao ou divisao monetaria acontece em ponto flutuante.

function centavos(valor, campo) {
  const numero = Number(valor);
  if (!Number.isSafeInteger(numero) || numero < 0) {
    throw new Error(`Agregado financeiro invalido em ${campo}.`);
  }
  return numero;
}

const SQL_TOTAIS = `
  WITH janela AS (
    SELECT
      ($1::date::timestamp AT TIME ZONE '${FUSO_FINANCEIRO}') AS inicio_ts,
      (($2::date + 1)::timestamp AT TIME ZONE '${FUSO_FINANCEIRO}') AS fim_ts
  )
  SELECT
    (SELECT COALESCE(SUM(valor_centavos), 0)::text
       FROM pagamentos, janela
      WHERE situacao = 'confirmed'
        AND confirmado_em >= janela.inicio_ts
        AND confirmado_em < janela.fim_ts) AS recebido,
    (SELECT COALESCE(SUM(valor_centavos), 0)::text
       FROM pagamentos
      WHERE situacao IN ('pending', 'overdue')
        AND vencimento BETWEEN $1::date AND $2::date
        AND vencimento >= (now() AT TIME ZONE '${FUSO_FINANCEIRO}')::date) AS a_receber,
    (SELECT COALESCE(SUM(valor_centavos), 0)::text
       FROM pagamentos
      WHERE situacao IN ('pending', 'overdue')
        AND vencimento BETWEEN $1::date AND $2::date
        AND vencimento < (now() AT TIME ZONE '${FUSO_FINANCEIRO}')::date) AS atrasado,
    (SELECT count(*)::text
       FROM assinaturas, janela
      WHERE situacao IN ('active', 'cancel_scheduled')
        AND periodo_inicio < janela.fim_ts
        AND (periodo_fim IS NULL OR periodo_fim > janela.inicio_ts)) AS assinaturas_ativas
`;

const SQL_SERIE = `
  WITH janela AS (
    SELECT
      $1::date AS inicio,
      $2::date AS fim,
      ($1::date::timestamp AT TIME ZONE '${FUSO_FINANCEIRO}') AS inicio_ts,
      (($2::date + 1)::timestamp AT TIME ZONE '${FUSO_FINANCEIRO}') AS fim_ts
  ),
  meses AS (
    SELECT generate_series(
      date_trunc('month', $1::date),
      date_trunc('month', $2::date),
      interval '1 month'
    )::date AS mes
  )
  SELECT
    to_char(m.mes, 'YYYY-MM') AS mes,
    COALESCE((
      SELECT SUM(p.valor_centavos)
        FROM pagamentos p, janela j
       WHERE p.situacao = 'confirmed'
         AND p.confirmado_em >= GREATEST(
               (m.mes::timestamp AT TIME ZONE '${FUSO_FINANCEIRO}'), j.inicio_ts)
         AND p.confirmado_em < LEAST(
               ((m.mes + interval '1 month')::timestamp AT TIME ZONE '${FUSO_FINANCEIRO}'),
               j.fim_ts)
    ), 0)::text AS recebido,
    COALESCE((
      SELECT SUM(p.valor_centavos)
        FROM pagamentos p, janela j
       WHERE p.situacao IN ('pending', 'overdue')
         AND p.vencimento >= GREATEST(m.mes, j.inicio)
         AND p.vencimento < LEAST((m.mes + interval '1 month')::date, j.fim + 1)
    ), 0)::text AS previsto
    FROM meses m
   ORDER BY m.mes
`;

export async function resumoFinanceiro(periodo) {
  const parametros = [periodo.inicio, periodo.fim];
  const [totais, serie] = await Promise.all([
    consultar(SQL_TOTAIS, parametros),
    consultar(SQL_SERIE, parametros),
  ]);

  const linha = totais.rows[0];
  return {
    periodo: {
      tipo: periodo.tipo,
      inicio: periodo.inicio,
      fim: periodo.fim,
      meses: periodo.meses,
    },
    indicadores: {
      receita_recebida_centavos: centavos(linha.recebido, "receita_recebida"),
      valores_a_receber_centavos: centavos(linha.a_receber, "valores_a_receber"),
      pagamentos_atrasados_centavos: centavos(linha.atrasado, "pagamentos_atrasados"),
      assinaturas_ativas: centavos(linha.assinaturas_ativas, "assinaturas_ativas"),
    },
    serie: serie.rows.map((item) => ({
      mes: item.mes,
      recebido_centavos: centavos(item.recebido, "serie_recebido"),
      previsto_centavos: centavos(item.previsto, "serie_previsto"),
    })),
  };
}
