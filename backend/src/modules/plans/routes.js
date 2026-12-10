import { Router } from "express";
import { exigirPapel } from "../authentication/middleware.js";
import { booleano, enumerado, inteiroPositivo, objeto, texto, uuid } from "../../shared/validate.js";
import { atualizarPlano, criarPlano, listarPlanos, obterPlano } from "./service.js";

export const rotasPlanos = Router();

rotasPlanos.get("/", async (req, res) => {
  const planos = await listarPlanos({ incluirInativos: req.usuario.papel === "admin" });
  res.json({ planos });
});

rotasPlanos.get("/:id", async (req, res) => {
  const plano = await obterPlano(uuid(req.params.id));
  if (!plano.ativo && req.usuario.papel !== "admin") {
    return res.status(404).json({
      erro: { codigo: "nao_encontrado", mensagem: "Plano nao encontrado." },
    });
  }
  res.json({ plano });
});

export const rotasAdminPlanos = Router();

function validarPlano(corpo, parcial = false) {
  const dados = {};
  if (!parcial || corpo.nome !== undefined) {
    dados.nome = texto(corpo.nome, "nome", { min: 2, max: 80 });
  }
  if (!parcial || corpo.descricao !== undefined) {
    dados.descricao = texto(corpo.descricao ?? "", "descricao", { min: 0, max: 500, padrao: "" });
  }
  if (!parcial || corpo.preco_centavos !== undefined) {
    dados.precoCentavos = inteiroPositivo(corpo.preco_centavos, "preco_centavos");
  }
  if (!parcial || corpo.periodicidade !== undefined) {
    dados.periodicidade = enumerado(corpo.periodicidade, "periodicidade", ["mensal", "anual"]);
  }
  if (corpo.ativo !== undefined) dados.ativo = booleano(corpo.ativo, "ativo");
  return dados;
}

rotasAdminPlanos.post("/", exigirPapel("admin"), async (req, res) => {
  const dados = validarPlano(objeto(req.body));
  const plano = await criarPlano(
    { ...dados, ativo: dados.ativo ?? true },
    { usuarioId: req.usuario.id, ip: req.ip }
  );
  res.status(201).json({ plano });
});

rotasAdminPlanos.patch("/:id", exigirPapel("admin"), async (req, res) => {
  const dados = validarPlano(objeto(req.body), true);
  const plano = await atualizarPlano(uuid(req.params.id), dados, {
    usuarioId: req.usuario.id,
    ip: req.ip,
  });
  res.json({ plano });
});
