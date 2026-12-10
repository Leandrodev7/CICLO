import { consultar, comTransacao } from "../../shared/db.js";
import { erroConflito, erroNaoEncontrado } from "../../shared/errors.js";
import { auditar } from "../audit/audit.js";

export async function listarPlanos({ incluirInativos = false } = {}) {
  const { rows } = await consultar(
    `SELECT id, nome, descricao, preco_centavos, periodicidade, ativo, criado_em, atualizado_em
     FROM planos
     ${incluirInativos ? "" : "WHERE ativo"}
     ORDER BY ativo DESC, preco_centavos ASC`
  );
  return rows;
}

export async function obterPlano(id) {
  const { rows } = await consultar(
    `SELECT id, nome, descricao, preco_centavos, periodicidade, ativo, criado_em, atualizado_em
     FROM planos WHERE id = $1`,
    [id]
  );
  if (!rows[0]) throw erroNaoEncontrado("Plano nao encontrado.");
  return rows[0];
}

export async function criarPlano(dados, contexto) {
  try {
    const resultado = await comTransacao(async (client) => {
      const { rows } = await client.query(
        `INSERT INTO planos (nome, descricao, preco_centavos, periodicidade, ativo)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, nome, descricao, preco_centavos, periodicidade, ativo, criado_em, atualizado_em`,
        [dados.nome, dados.descricao, dados.precoCentavos, dados.periodicidade, dados.ativo]
      );
      await auditar(client, {
        atorUsuarioId: contexto.usuarioId,
        atorPapel: "admin",
        acao: "plano.criado",
        entidadeTipo: "plano",
        entidadeId: rows[0].id,
        metadados: {
          nome: dados.nome,
          preco_centavos: dados.precoCentavos,
          periodicidade: dados.periodicidade,
        },
        ip: contexto.ip,
      });
      return rows[0];
    });
    return resultado;
  } catch (erro) {
    if (erro.code === "23505") {
      throw erroConflito("Ja existe um plano com este nome.");
    }
    throw erro;
  }
}

export async function atualizarPlano(id, dados, contexto) {
  const anterior = await obterPlano(id);

  try {
    const resultado = await comTransacao(async (client) => {
      const { rows } = await client.query(
        `UPDATE planos
         SET nome = $2, descricao = $3, preco_centavos = $4, periodicidade = $5, ativo = $6
         WHERE id = $1
         RETURNING id, nome, descricao, preco_centavos, periodicidade, ativo, criado_em, atualizado_em`,
        [
          id,
          dados.nome ?? anterior.nome,
          dados.descricao ?? anterior.descricao,
          dados.precoCentavos ?? anterior.preco_centavos,
          dados.periodicidade ?? anterior.periodicidade,
          dados.ativo ?? anterior.ativo,
        ]
      );

      await auditar(client, {
        atorUsuarioId: contexto.usuarioId,
        atorPapel: "admin",
        acao: "plano.atualizado",
        entidadeTipo: "plano",
        entidadeId: id,
        metadados: {
          antes: {
            nome: anterior.nome,
            preco_centavos: anterior.preco_centavos,
            periodicidade: anterior.periodicidade,
            ativo: anterior.ativo,
          },
          depois: {
            nome: rows[0].nome,
            preco_centavos: rows[0].preco_centavos,
            periodicidade: rows[0].periodicidade,
            ativo: rows[0].ativo,
          },
        },
        ip: contexto.ip,
      });

      return rows[0];
    });

    return resultado;
  } catch (erro) {
    if (erro.code === "23505") {
      throw erroConflito("Ja existe um plano com este nome.");
    }
    throw erro;
  }
}
