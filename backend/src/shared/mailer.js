import { appendFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { config } from "../config/index.js";
import { AppError } from "./errors.js";
import { logger } from "./logger.js";

// Email local: em desenvolvimento/teste grava em .local-outbox (ignorado pelo
// Git) ou apenas registra no log, sem expor o link. Nao existe provedor real
// de e-mail integrado; em producao o envio falha de forma segura e nenhum
// link/token e gravado em arquivo, log ou mensagem de erro.

export function envioEmailDisponivel() {
  return !config.producao;
}

// Injecao de falha restrita ao ambiente de teste, usada para comprovar que
// uma falha de envio nao deixa tokens validos. Nunca atua em producao.
function falhaDeEnvioSimulada() {
  return config.teste && process.env.CICLO_TESTE_FALHA_EMAIL === "1";
}

export async function enviarEmail({ para, assunto, texto, link }) {
  if (!envioEmailDisponivel()) {
    // Sem provedor real: registra apenas o motivo. O link nunca entra no log.
    logger.error("Envio de e-mail indisponivel: nenhum provedor real configurado", {
      assunto,
    });
    throw new AppError(
      503,
      "email_indisponivel",
      "Envio de e-mail indisponivel neste ambiente."
    );
  }

  if (falhaDeEnvioSimulada()) {
    throw new AppError(503, "email_indisponivel", "Falha de envio de e-mail simulada.");
  }

  const mensagem = {
    para,
    assunto,
    texto,
    link: link ?? null,
    horario: new Date().toISOString(),
  };

  if (config.mailMode === "console" || config.teste) {
    logger.info("Email simulado", {
      para,
      assunto,
      link: link ? "[disponivel no modo de desenvolvimento]" : undefined,
    });
    return mensagem;
  }

  await mkdir(config.outboxDir, { recursive: true });
  const arquivo = path.join(config.outboxDir, "emails.jsonl");
  await appendFile(arquivo, `${JSON.stringify(mensagem)}\n`, "utf8");
  logger.info("Email gravado na outbox local", { para, assunto, arquivo });
  return mensagem;
}
