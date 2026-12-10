import { Router } from "express";
import { exigirPapel } from "../authentication/middleware.js";
import { listarEventos, receberEvento, reprocessarEvento } from "./service.js";
import { uuid } from "../../shared/validate.js";

const SITUACOES = new Set(["pending", "processing", "processed", "failed", "ignored"]);

export const rotasWebhooks = Router();

rotasWebhooks.post("/:provedor", async (req, res) => {
  const resultado = await receberEvento({
    provedor: req.params.provedor,
    corpoBruto: req.corpoBruto,
    cabecalhos: req.headers,
    ip: req.ip,
  });
  // Resposta somente depois da persistencia (ou da deteccao de duplicidade).
  res.status(200).json({ recebido: true, duplicado: resultado.duplicado });
});

export const rotasAdminEventos = Router();

rotasAdminEventos.get("/", exigirPapel("admin"), async (req, res) => {
  const situacao = SITUACOES.has(req.query.situacao) ? req.query.situacao : null;
  const eventos = await listarEventos({
    situacao,
    limite: Number(req.query.limite ?? 50),
    deslocamento: Number(req.query.deslocamento ?? 0),
  });
  res.json({ eventos });
});

rotasAdminEventos.post("/:id/reprocessar", exigirPapel("admin"), async (req, res) => {
  await reprocessarEvento(uuid(req.params.id), {
    usuarioId: req.usuario.id,
    ip: req.ip,
  });
  res.status(202).json({ ok: true });
});
