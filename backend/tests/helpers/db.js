import { comTransacao, consultar, fecharPool } from "../../src/shared/db.js";
import { validarBancoDeTeste } from "../../src/config/index.js";

// Banco dedicado de teste. Desabilita apenas o trigger de TRUNCATE da auditoria,
// que existe para impedir limpeza em producao.
export async function limparBanco() {
  // Barreira final antes do TRUNCATE: aborta se nao for o ciclo_test local.
  validarBancoDeTeste();

  // DISABLE, TRUNCATE e ENABLE na mesma transacao. Se qualquer passo falhar,
  // o rollback restaura o trigger habilitado e nenhum dado e apagado.
  await comTransacao(async (client) => {
    await client.query("ALTER TABLE auditoria DISABLE TRIGGER auditoria_sem_truncate");
    await client.query(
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
    await client.query("ALTER TABLE auditoria ENABLE TRIGGER auditoria_sem_truncate");
  });
}

export async function contar(tabela) {
  const { rows } = await consultar(`SELECT count(*)::int AS total FROM ${tabela}`);
  return rows[0].total;
}

export { consultar, fecharPool };
