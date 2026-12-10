export async function auditar(client, dados) {
  const {
    atorUsuarioId = null,
    atorPapel = null,
    acao,
    entidadeTipo,
    entidadeId = null,
    metadados = {},
    ip = null,
  } = dados;

  await client.query(
    `INSERT INTO auditoria
       (ator_usuario_id, ator_papel, acao, entidade_tipo, entidade_id, metadados, ip)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7)`,
    [atorUsuarioId, atorPapel, acao, entidadeTipo, entidadeId, JSON.stringify(metadados), ip]
  );
}
