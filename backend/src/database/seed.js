import { randomBytes } from "node:crypto";
import { config } from "../config/index.js";
import { hashSenha } from "../shared/security.js";
import { fecharPool, pool } from "../shared/db.js";
import { logger } from "../shared/logger.js";
import { auditar } from "../modules/audit/audit.js";

// Seeds sao exclusivamente de desenvolvimento/teste. Nunca rode em producao.

const PLANOS = [
  {
    nome: "Essencial",
    descricao: "Para quem usa o sistema individualmente, com historico completo.",
    precoCentavos: 4900,
    periodicidade: "mensal",
  },
  {
    nome: "Profissional",
    descricao: "Para equipes pequenas, com suporte prioritario e relatorios.",
    precoCentavos: 14900,
    periodicidade: "mensal",
  },
  {
    nome: "Anual",
    descricao: "Plano profissional cobrado uma vez por ano, com desconto.",
    precoCentavos: 149000,
    periodicidade: "anual",
  },
];

const CLIENTES_DEMO = [
  {
    email: "ana.demo@ciclo.local",
    nome: "Ana Ribeiro",
    documento: "000.000.000-00",
    telefone: "+55 11 90000-0001",
  },
  {
    email: "bruno.demo@ciclo.local",
    nome: "Bruno Salles",
    documento: "111.111.111-11",
    telefone: "+55 11 90000-0002",
  },
];

function senhaDemo() {
  const daConfiguracao = (process.env.CICLO_SEED_PASSWORD || "").trim();
  if (daConfiguracao.length >= 12) return daConfiguracao;
  return `Demo${randomBytes(6).toString("hex")}!`;
}

export async function semear({ silencioso = false } = {}) {
  if (config.producao) {
    throw new Error("Seeds nao podem rodar com NODE_ENV=production.");
  }

  const client = await pool.connect();
  const senha = senhaDemo();
  try {
    await client.query("BEGIN");

    for (const plano of PLANOS) {
      await client.query(
        `INSERT INTO planos (nome, descricao, preco_centavos, periodicidade)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (lower(nome)) DO NOTHING`,
        [plano.nome, plano.descricao, plano.precoCentavos, plano.periodicidade]
      );
    }

    const hash = await hashSenha(senha);
    for (const demo of CLIENTES_DEMO) {
      const usuario = await client.query(
        `INSERT INTO usuarios (email, senha_hash, papel, email_verificado_em)
         VALUES ($1, $2, 'cliente', now())
         ON CONFLICT (lower(email)) DO NOTHING
         RETURNING id`,
        [demo.email, hash]
      );
      if (usuario.rowCount === 0) continue;

      const cliente = await client.query(
        `INSERT INTO clientes (usuario_id, nome_completo, documento, telefone)
         VALUES ($1, $2, $3, $4)
         RETURNING id`,
        [usuario.rows[0].id, demo.nome, demo.documento, demo.telefone]
      );

      await auditar(client, {
        atorUsuarioId: null,
        atorPapel: "sistema",
        acao: "seed.cliente.criado",
        entidadeTipo: "cliente",
        entidadeId: cliente.rows[0].id,
        metadados: { email: demo.email },
      });
    }

    await client.query("COMMIT");
    if (!silencioso) {
      logger.info("Seed concluido", {
        planos: PLANOS.length,
        clientesDemo: CLIENTES_DEMO.map((c) => c.email),
        senhaDemo: process.env.CICLO_SEED_PASSWORD ? "[definida no ambiente]" : senha,
      });
    }
    return { senha };
  } catch (erro) {
    await client.query("ROLLBACK");
    throw erro;
  } finally {
    client.release();
  }
}

const executadoDiretamente =
  process.argv[1] && process.argv[1].endsWith("seed.js");

if (executadoDiretamente) {
  try {
    await semear();
  } catch (erro) {
    logger.error("Falha no seed", { erro: erro.message });
    process.exitCode = 1;
  } finally {
    await fecharPool();
  }
}
