import { randomBytes } from "node:crypto";
import { config } from "../../config/index.js";

export function adicionarPeriodo(referencia, periodicidade) {
  const data = new Date(referencia);
  if (periodicidade === "anual") {
    const resultado = new Date(data);
    resultado.setUTCFullYear(resultado.getUTCFullYear() + 1);
    return resultado;
  }

  const dia = data.getUTCDate();
  const alvo = new Date(Date.UTC(data.getUTCFullYear(), data.getUTCMonth(), 1));
  alvo.setUTCMonth(alvo.getUTCMonth() + 1);
  const ultimoDia = new Date(
    Date.UTC(alvo.getUTCFullYear(), alvo.getUTCMonth() + 1, 0)
  ).getUTCDate();
  alvo.setUTCDate(Math.min(dia, ultimoDia));
  return alvo;
}

export function dataISO(data = new Date()) {
  return new Date(data).toISOString().slice(0, 10);
}

export function gerarCobrancaSimulada() {
  return {
    idExterno: `sim_${randomBytes(10).toString("hex")}`,
    tokenCheckout: randomBytes(24).toString("base64url"),
    tokenCheckoutExpiraEm: new Date(Date.now() + config.limites.tokenCheckoutMs),
  };
}

export async function inserirPagamento(client, dados) {
  const { rows } = await client.query(
    `INSERT INTO pagamentos
       (cliente_id, assinatura_id, valor_centavos, situacao, vencimento,
        periodo_inicio, periodo_fim, provedor, id_externo, token_checkout_hash,
        token_checkout_expira_em)
     VALUES ($1, $2, $3, 'pending', $4, $5, $6, $7, $8, $9, $10)
     ON CONFLICT (assinatura_id, periodo_inicio) DO NOTHING
     RETURNING *`,
    [
      dados.clienteId,
      dados.assinaturaId,
      dados.valorCentavos,
      dados.vencimento,
      dados.periodoInicio,
      dados.periodoFim,
      dados.provedor,
      dados.idExterno ?? null,
      dados.tokenCheckoutHash ?? null,
      dados.tokenCheckoutExpiraEm ?? null,
    ]
  );
  return rows[0] ?? null;
}
