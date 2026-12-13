import pg from "pg";
import { config, validarBancoDeTeste } from "../config/index.js";
import { montarConfiguracaoBanco } from "./tls-db.js";

const { Pool, types } = pg;

// Em modo de teste, recusa abrir conexao para qualquer banco que nao seja o
// ciclo_test dedicado. Acontece antes de qualquer query destrutiva.
if (config.teste) {
  validarBancoDeTeste();
}

// Valores monetarios sao bigint em centavos; o dominio cabe com folga em Number.
types.setTypeParser(20, (valor) => Number(valor));

export const pool = new Pool({
  ...montarConfiguracaoBanco(config.databaseUrl, config.ambiente),
  max: 10,
  idleTimeoutMillis: 10_000,
  connectionTimeoutMillis: 5_000,
  application_name: "ciclo-backend",
});

pool.on("error", (erro) => {
  console.error(JSON.stringify({ nivel: "error", mensagem: "Erro no pool PostgreSQL", erro: erro.message }));
});

export async function consultar(texto, parametros = []) {
  return pool.query(texto, parametros);
}

export async function comTransacao(fn, opcoes = {}) {
  const client = await pool.connect();
  try {
    await client.query(opcoes.isolamento ? `BEGIN ISOLATION LEVEL ${opcoes.isolamento}` : "BEGIN");
    const resultado = await fn(client);
    await client.query("COMMIT");
    return resultado;
  } catch (erro) {
    try {
      await client.query("ROLLBACK");
    } catch {
      // conexao ja encerrada; nada a fazer
    }
    throw erro;
  } finally {
    client.release();
  }
}

export async function fecharPool() {
  await pool.end();
}
