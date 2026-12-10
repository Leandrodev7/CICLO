import { consultar, fecharPool } from "../../src/shared/db.js";

// Banco dedicado de teste. Desabilita apenas o trigger de TRUNCATE da auditoria,
// que existe para impedir limpeza em producao.
export async function limparBanco() {
  await consultar("ALTER TABLE auditoria DISABLE TRIGGER auditoria_sem_truncate");
  try {
    await consultar(
      `TRUNCATE TABLE
         auditoria,
         chaves_idempotencia,
         eventos_provedor,
         pagamentos,
         assinaturas,
         planos,
         clientes,
         limites_tentativas,
         tokens_autenticacao,
         sessoes,
         usuarios
       RESTART IDENTITY CASCADE`
    );
  } finally {
    await consultar("ALTER TABLE auditoria ENABLE TRIGGER auditoria_sem_truncate");
  }
}

export async function contar(tabela) {
  const { rows } = await consultar(`SELECT count(*)::int AS total FROM ${tabela}`);
  return rows[0].total;
}

export { consultar, fecharPool };
