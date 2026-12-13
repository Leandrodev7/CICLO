import { consultar, comTransacao } from "../../shared/db.js";
import { erroNaoEncontrado } from "../../shared/errors.js";
import { mascararDocumento } from "../../shared/documento.js";
import { auditar } from "../audit/audit.js";

export async function obterClientePorUsuario(usuarioId) {
  const { rows } = await consultar(
    `SELECT id, usuario_id, nome_completo, documento, telefone, situacao, criado_em, atualizado_em
     FROM clientes WHERE usuario_id = $1`,
    [usuarioId]
  );
  if (!rows[0]) throw erroNaoEncontrado("Cadastro de cliente nao encontrado.");
  return rows[0];
}

export async function atualizarCliente(usuarioId, dados, contexto) {
  const atual = await obterClientePorUsuario(usuarioId);

  const resultado = await comTransacao(async (client) => {
    const { rows } = await client.query(
      `UPDATE clientes
       SET nome_completo = $2, telefone = $3, documento = $4
       WHERE id = $1
       RETURNING id, nome_completo, documento, telefone, situacao, atualizado_em`,
      [
        atual.id,
        dados.nomeCompleto ?? atual.nome_completo,
        dados.telefone !== undefined ? dados.telefone : atual.telefone,
        dados.documento !== undefined ? dados.documento : atual.documento,
      ]
    );

    await auditar(client, {
      atorUsuarioId: usuarioId,
      atorPapel: contexto.papel,
      acao: "cliente.perfil.atualizado",
      entidadeTipo: "cliente",
      entidadeId: atual.id,
      metadados: { campos: Object.keys(dados) },
      ip: contexto.ip,
    });

    return rows[0];
  });

  return resultado;
}

export async function listarClientes({ busca, situacao, limite = 50, deslocamento = 0 }) {
  const filtros = [];
  const parametros = [];
  if (busca) {
    parametros.push(`%${busca}%`);
    filtros.push(
      `(c.nome_completo ILIKE $${parametros.length} OR u.email ILIKE $${parametros.length})`
    );
  }
  if (situacao) {
    parametros.push(situacao);
    filtros.push(`c.situacao = $${parametros.length}`);
  }
  const onde = filtros.length ? `WHERE ${filtros.join(" AND ")}` : "";

  parametros.push(Math.min(Math.max(limite, 1), 100), Math.max(deslocamento, 0));

  const { rows } = await consultar(
    `SELECT c.id, c.nome_completo, u.email, c.telefone, c.situacao, c.criado_em,
            a.situacao AS assinatura_situacao, a.plano_nome
     FROM clientes c
     JOIN usuarios u ON u.id = c.usuario_id
     LEFT JOIN assinaturas a ON a.cliente_id = c.id
       AND a.situacao IN ('pending_checkout', 'active', 'past_due', 'cancel_scheduled')
     ${onde}
     ORDER BY c.criado_em DESC
     LIMIT $${parametros.length - 1} OFFSET $${parametros.length}`,
    parametros
  );

  return rows;
}

export async function obterClienteAdmin(id) {
  const { rows } = await consultar(
    `SELECT c.id, c.nome_completo, u.email, c.telefone, c.documento, c.situacao,
            c.criado_em, c.atualizado_em
     FROM clientes c JOIN usuarios u ON u.id = c.usuario_id
     WHERE c.id = $1`,
    [id]
  );
  if (!rows[0]) throw erroNaoEncontrado("Cliente nao encontrado.");

  // A ficha administrativa nao precisa do documento completo; o titular
  // continua vendo o valor integral em /api/auth/me.
  const cliente = { ...rows[0], documento: mascararDocumento(rows[0].documento) };

  const assinaturas = await consultar(
    `SELECT id, plano_nome, preco_centavos, periodicidade, situacao,
            periodo_inicio, periodo_fim, cancelar_no_fim, criado_em
     FROM assinaturas WHERE cliente_id = $1
     ORDER BY criado_em DESC`,
    [id]
  );

  return { ...cliente, assinaturas: assinaturas.rows };
}
