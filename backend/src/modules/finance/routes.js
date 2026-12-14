import { Router } from "express";
import { exigirPapel } from "../authentication/middleware.js";
import { resolverPeriodo } from "./periodo.js";
import { resumoFinanceiro } from "./service.js";

export const rotasAdminFinanceiro = Router();

// Indicadores agregados: nenhum dado pessoal ou identificador de cliente sai
// desta rota. A autorizacao administrativa e verificada no backend, nunca
// apenas no frontend.
rotasAdminFinanceiro.get("/", exigirPapel("admin"), async (req, res) => {
  const periodo = resolverPeriodo(req.query);
  // Indicador agregado e sensivel: nao pode ficar em cache de navegador, proxy
  // ou CDN. ETag/304 por si so ainda permitiria reutilizar a resposta anterior.
  res.set("Cache-Control", "no-store");
  res.json(await resumoFinanceiro(periodo));
});
