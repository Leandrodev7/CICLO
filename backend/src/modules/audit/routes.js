import { Router } from "express";
import { exigirPapel } from "../authentication/middleware.js";
import { consultar } from "../../shared/db.js";

export const rotasAuditoria = Router();

rotasAuditoria.get("/", exigirPapel("admin"), async (req, res) => {
  const filtros = [];
  const parametros = [];

  if (typeof req.query.acao === "string" && req.query.acao.trim()) {
    parametros.push(req.query.acao.trim().slice(0, 80));
    filtros.push(`acao = $${parametros.length}`);
  }
  if (typeof req.query.entidade_tipo === "string" && req.query.entidade_tipo.trim()) {
    parametros.push(req.query.entidade_tipo.trim().slice(0, 40));
    filtros.push(`entidade_tipo = $${parametros.length}`);
  }
  if (typeof req.query.entidade_id === "string" && req.query.entidade_id.trim()) {
    parametros.push(req.query.entidade_id.trim().slice(0, 60));
    filtros.push(`entidade_id = $${parametros.length}`);
  }

  const limite = Math.min(Math.max(Number(req.query.limite ?? 50), 1), 100);
  const deslocamento = Math.max(Number(req.query.deslocamento ?? 0), 0);
  parametros.push(limite, deslocamento);

  const { rows } = await consultar(
    `SELECT id, ator_usuario_id, ator_papel, acao, entidade_tipo, entidade_id,
            metadados, ip, criado_em
     FROM auditoria
     ${filtros.length ? `WHERE ${filtros.join(" AND ")}` : ""}
     ORDER BY criado_em DESC, id DESC
     LIMIT $${parametros.length - 1} OFFSET $${parametros.length}`,
    parametros
  );

  res.json({ registros: rows });
});
