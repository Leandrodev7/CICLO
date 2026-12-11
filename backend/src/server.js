import { config, validarConfiguracao } from "./config/index.js";
import { criarApp } from "./app.js";
import { consultar, fecharPool } from "./shared/db.js";
import { logger } from "./shared/logger.js";
import { iniciarWorker } from "./jobs/worker.js";

validarConfiguracao();
const app = criarApp();

try {
  await consultar("SELECT 1");
} catch (erro) {
  logger.error("Banco indisponivel na inicializacao", { erro: erro.message });
  process.exit(1);
}

const servidor = app.listen(config.porta, (erro) => {
  if (erro) {
    logger.error("Falha ao iniciar servidor", {
      porta: config.porta,
      erro: erro.message,
    });
    process.exit(1);
  }

  logger.info("Servidor iniciado", {
    porta: servidor.address().port,
    ambiente: config.ambiente,
    provedor: config.provedorPagamento,
  });
});

// Jobs no mesmo processo por simplicidade de implantacao local.
const workerPromise = iniciarWorker({ intervaloMs: config.limites.jobIntervaloMs });

async function encerrar(sinal) {
  logger.info("Encerrando servidor", { sinal });
  servidor.close(async () => {
    await fecharPool();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
  await workerPromise.catch(() => {});
}

process.once("SIGINT", () => encerrar("SIGINT"));
process.once("SIGTERM", () => encerrar("SIGTERM"));

export { app, servidor };
