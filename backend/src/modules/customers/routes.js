import { Router } from "express";
import { exigirPapel } from "../authentication/middleware.js";
import { objeto, texto, uuid } from "../../shared/validate.js";
import { atualizarCliente, listarClientes, obterClienteAdmin, obterClientePorUsuario } from "./service.js";

export const rotasClientes = Router();

rotasClientes.get("/me", exigirPapel("cliente"), async (req, res) => {
  const cliente = await obterClientePorUsuario(req.usuario.id);
  res.json({ cliente });
});

rotasClientes.patch("/me", exigirPapel("cliente"), async (req, res) => {
  const corpo = objeto(req.body);
  const dados = {};
  if (corpo.nome_completo !== undefined) {
    dados.nomeCompleto = texto(corpo.nome_completo, "nome_completo", { min: 3, max: 120 });
  }
  if (corpo.telefone !== undefined) {
    dados.telefone = corpo.telefone === null ? null : texto(corpo.telefone, "telefone", { max: 30 });
  }
  if (corpo.documento !== undefined) {
    dados.documento = corpo.documento === null ? null : texto(corpo.documento, "documento", { max: 30 });
  }
  const cliente = await atualizarCliente(req.usuario.id, dados, {
    ip: req.ip,
    papel: req.usuario.papel,
  });
  res.json({ cliente });
});

export const rotasAdminClientes = Router();

rotasAdminClientes.get("/", exigirPapel("admin"), async (req, res) => {
  const busca = typeof req.query.busca === "string" ? req.query.busca.trim().slice(0, 100) : null;
  const situacao = ["ativo", "inativo"].includes(req.query.situacao) ? req.query.situacao : null;
  const limite = Number(req.query.limite ?? 50);
  const deslocamento = Number(req.query.deslocamento ?? 0);
  const clientes = await listarClientes({
    busca,
    situacao,
    limite: Number.isFinite(limite) ? limite : 50,
    deslocamento: Number.isFinite(deslocamento) ? deslocamento : 0,
  });
  res.json({ clientes });
});

rotasAdminClientes.get("/:id", exigirPapel("admin"), async (req, res) => {
  const cliente = await obterClienteAdmin(uuid(req.params.id));
  res.json({ cliente });
});
