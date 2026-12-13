import { Router } from "express";
import { exigirPapel } from "../authentication/middleware.js";
import { config } from "../../config/index.js";
import { criarLimitador } from "../../shared/ratelimit.js";
import { objeto, texto, uuid } from "../../shared/validate.js";
import { obterClientePorUsuario } from "../customers/service.js";
import {
  estornarPagamento,
  gerarCheckoutDoCliente,
  indicadores,
  listarPagamentosAdmin,
  listarPagamentosCliente,
  obterPagamentoDoCliente,
  resumoCheckout,
  simularPagamento,
} from "./service.js";

const SITUACOES = new Set(["pending", "confirmed", "overdue", "failed", "canceled", "refunded"]);

export const rotasPagamentos = Router();

rotasPagamentos.get("/", exigirPapel("cliente"), async (req, res) => {
  const cliente = await obterClientePorUsuario(req.usuario.id);
  const pagamentos = await listarPagamentosCliente(cliente.id, {
    situacao: SITUACOES.has(req.query.situacao) ? req.query.situacao : null,
    limite: Number(req.query.limite ?? 50),
    deslocamento: Number(req.query.deslocamento ?? 0),
  });
  res.json({ pagamentos });
});

rotasPagamentos.get("/:id", exigirPapel("cliente"), async (req, res) => {
  const pagamento = await obterPagamentoDoCliente(req.usuario.id, uuid(req.params.id));
  res.json({ pagamento });
});

rotasPagamentos.post("/:id/checkout", exigirPapel("cliente"), async (req, res) => {
  const checkout = await gerarCheckoutDoCliente(req.usuario.id, uuid(req.params.id));
  res.status(201).json({ checkout });
});

export const rotasCheckout = Router();

const limitarCheckout = criarLimitador("checkout");

// Defesa em profundidade: mesmo que a aplicacao chegue a producao com o
// simulador configurado, a rota publica de simulacao responde 404.
function exigirSimuladorPublico(req, res, next) {
  if (!config.simuladorHabilitado) {
    return res.status(404).json({
      erro: { codigo: "simulador_desabilitado", mensagem: "Recurso indisponivel." },
    });
  }
  return next();
}

rotasCheckout.get("/:token", limitarCheckout, async (req, res) => {
  const resumo = await resumoCheckout(texto(req.params.token, "token", { min: 20, max: 100 }));
  res.json(resumo);
});

rotasCheckout.post("/:token/simular", limitarCheckout, exigirSimuladorPublico, async (req, res) => {
  const corpo = objeto(req.body);
  const resultado = texto(corpo.resultado, "resultado", { max: 30 });
  const retorno = await simularPagamento(
    texto(req.params.token, "token", { min: 20, max: 100 }),
    resultado,
    { ip: req.ip }
  );
  res.status(202).json(retorno);
});

export const rotasAdminPagamentos = Router();

rotasAdminPagamentos.get("/", exigirPapel("admin"), async (req, res) => {
  const pagamentos = await listarPagamentosAdmin({
    situacao: SITUACOES.has(req.query.situacao) ? req.query.situacao : null,
    clienteId: req.query.cliente_id ? uuid(req.query.cliente_id, "cliente_id") : null,
    limite: Number(req.query.limite ?? 50),
    deslocamento: Number(req.query.deslocamento ?? 0),
  });
  res.json({ pagamentos });
});

rotasAdminPagamentos.get("/indicadores", exigirPapel("admin"), async (req, res) => {
  res.json(await indicadores());
});

rotasAdminPagamentos.post("/:id/estornar", exigirPapel("admin"), async (req, res) => {
  const resultado = await estornarPagamento(uuid(req.params.id), {
    usuarioId: req.usuario.id,
    ip: req.ip,
  });
  res.status(202).json(resultado);
});
