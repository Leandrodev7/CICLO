import { executarCiclo } from "./worker.js";
import { fecharPool } from "../shared/db.js";
import { logger } from "../shared/logger.js";

try {
  const resultado = await executarCiclo();
  logger.info("Ciclo unico concluido", resultado);
} catch (erro) {
  logger.error("Falha no ciclo unico", { erro: erro.message });
  process.exitCode = 1;
} finally {
  await fecharPool();
}
