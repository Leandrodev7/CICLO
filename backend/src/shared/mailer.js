import { appendFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { config } from "../config/index.js";
import { logger } from "./logger.js";

// Email simulado: grava em .local-outbox (ignorado pelo Git) e registra no log.
// A troca por um provedor real fica isolada nesta funcao.

export async function enviarEmail({ para, assunto, texto, link }) {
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

export async function lerOutbox(limite = 20) {
  const { readFile } = await import("node:fs/promises");
  try {
    const conteudo = await readFile(path.join(config.outboxDir, "emails.jsonl"), "utf8");
    return conteudo
      .split("\n")
      .filter(Boolean)
      .slice(-limite)
      .map((linha) => JSON.parse(linha));
  } catch (erro) {
    if (erro.code === "ENOENT") return [];
    throw erro;
  }
}
