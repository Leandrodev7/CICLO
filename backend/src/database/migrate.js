import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { logger } from "../shared/logger.js";
import { fecharPool, pool } from "../shared/db.js";

const PASTA = path.join(path.dirname(fileURLToPath(import.meta.url)), "migrations");
const TRAVA = 918_273_645;

export async function migrar({ silencioso = false } = {}) {
  const client = await pool.connect();
  const aplicadas = [];
  try {
    await client.query("SELECT pg_advisory_lock($1)", [TRAVA]);
    await client.query(`
      CREATE TABLE IF NOT EXISTS migracoes (
        nome text PRIMARY KEY,
        checksum text NOT NULL,
        aplicada_em timestamptz NOT NULL DEFAULT now()
      )
    `);

    const { rows } = await client.query("SELECT nome, checksum FROM migracoes");
    const registradas = new Map(rows.map((linha) => [linha.nome, linha.checksum]));

    const arquivos = (await readdir(PASTA))
      .filter((nome) => nome.endsWith(".sql"))
      .sort();

    for (const arquivo of arquivos) {
      const sql = await readFile(path.join(PASTA, arquivo), "utf8");
      const checksum = createHash("sha256").update(sql).digest("hex");
      const anterior = registradas.get(arquivo);

      if (anterior) {
        if (anterior !== checksum) {
          throw new Error(
            `Migration ${arquivo} foi alterada depois de aplicada. ` +
              "Crie uma nova migration em vez de editar o historico."
          );
        }
        continue;
      }

      await client.query("BEGIN");
      try {
        await client.query(sql);
        await client.query(
          "INSERT INTO migracoes (nome, checksum) VALUES ($1, $2)",
          [arquivo, checksum]
        );
        await client.query("COMMIT");
        aplicadas.push(arquivo);
      } catch (erro) {
        await client.query("ROLLBACK");
        throw new Error(`Falha ao aplicar ${arquivo}: ${erro.message}`, { cause: erro });
      }
    }

    if (!silencioso) {
      logger.info("Migracoes verificadas", {
        aplicadas,
        total: arquivos.length,
      });
    }
    return aplicadas;
  } finally {
    try {
      await client.query("SELECT pg_advisory_unlock($1)", [TRAVA]);
    } finally {
      client.release();
    }
  }
}

const executadoDiretamente =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (executadoDiretamente) {
  try {
    await migrar();
  } catch (erro) {
    logger.error("Falha na migracao", { erro: erro.message });
    process.exitCode = 1;
  } finally {
    await fecharPool();
  }
}
