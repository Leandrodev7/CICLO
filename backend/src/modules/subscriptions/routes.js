import { Router } from "express";
import { exigirPapel } from "../authentication/middleware.js";
import { objeto, uuid } from "../../shared/validate.js";
import { obterClientePorUsuario } from "../customers/service.js";
import {
  cancelarDoCliente,
  cancelarPorAdmin,
  contratar,
  listarAdmin,
  listarDoCliente,
  obterAtual,
} from "./service.js";

export const rotasAssinaturas = Router();

rotasAssinaturas.get("/", exigirPapel("cliente"), async (req, res) => {
  const cliente = await obterClientePorUsuario(req.usuario.id);
  const assinaturas = await listarDoCliente(cliente.id);
  res.json({ assinaturas });
});

rotasAssinaturas.get("/atual", exigirPapel("cliente"), async (req, res) => {
  const cliente = await obterClientePorUsuario(req.usuario.id);
  const assinatura = await obterAtual(cliente.id);
  res.json({ assinatura });
});

rotasAssinaturas.post("/", exigirPapel("cliente"), async (req, res) => {
  const corpo = objeto(req.body);
  const resultado = await contratar(req.usuario.id, uuid(corpo.plano_id, "plano_id"), {
    papel: req.usuario.papel,
    ip: req.ip,
  });
  res.status(201).json(resultado);
});

rotasAssinaturas.post("/atual/cancelar", exigirPapel("cliente"), async (req, res) => {
  const resultado = await cancelarDoCliente(req.usuario.id, {
    papel: req.usuario.papel,
    ip: req.ip,
  });
  res.json(resultado);
});

export const rotasAdminAssinaturas = Router();

rotasAdminAssinaturas.get("/", exigirPapel("admin"), async (req, res) => {
  const situacoes = new Set([
    "pending_checkout",
    "active",
    "past_due",
    "cancel_scheduled",
    "canceled",
    "expired",
  ]);
  const assinaturas = await listarAdmin({
    situacao: situacoes.has(req.query.situacao) ? req.query.situacao : null,
    limite: Number(req.query.limite ?? 50),
    deslocamento: Number(req.query.deslocamento ?? 0),
  });
  res.json({ assinaturas });
});

rotasAdminAssinaturas.post("/:id/cancelar", exigirPapel("admin"), async (req, res) => {
  const resultado = await cancelarPorAdmin(uuid(req.params.id), {
    usuarioId: req.usuario.id,
    ip: req.ip,
  });
  res.json(resultado);
});
