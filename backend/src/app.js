import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { config, validarConfiguracao } from "./config/index.js";
import { AppError, serializarErro } from "./shared/errors.js";
import { logger, rotaSeguraParaLog } from "./shared/logger.js";
import { criarLimitador, limitarRequisicoes } from "./shared/ratelimit.js";
import { consultar } from "./shared/db.js";
import {
  autenticar,
  autenticarOpcional,
  origemPermitida,
  protegerCsrf,
} from "./modules/authentication/middleware.js";
import { rotasAutenticacao } from "./modules/authentication/routes.js";
import { rotasAdminClientes, rotasClientes } from "./modules/customers/routes.js";
import { rotasAdminPlanos, rotasPlanos } from "./modules/plans/routes.js";
import { rotasAdminAssinaturas, rotasAssinaturas } from "./modules/subscriptions/routes.js";
import {
  rotasAdminPagamentos,
  rotasCheckout,
  rotasPagamentos,
} from "./modules/payments/routes.js";
import { rotasAdminEventos, rotasWebhooks } from "./modules/webhooks/routes.js";
import { rotasAuditoria } from "./modules/audit/routes.js";
import { rotasAdminFinanceiro } from "./modules/finance/routes.js";

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const FRONTEND = path.join(RAIZ, "frontend");

export function criarApp() {
  validarConfiguracao();

  const app = express();
  app.disable("x-powered-by");
  // Nao confiar em proxies por padrao. Se houver proxy reverso conhecido,
  // TRUST_PROXY deve listar IPs/CIDRs explicitos (nunca true/*).
  app.set("trust proxy", config.trustProxy);

  app.use((req, res, next) => {
    res.set({
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "Referrer-Policy": "no-referrer",
      "Permissions-Policy": "geolocation=(), microphone=(), camera=()",
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Resource-Policy": "same-origin",
      "Content-Security-Policy":
        "default-src 'self'; img-src 'self' data:; style-src 'self'; " +
        "script-src 'self'; connect-src 'self'; form-action 'self'; " +
        "frame-ancestors 'none'; base-uri 'self'",
    });
    if (config.cookieSecure) {
      res.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
    }
    next();
  });

  app.use((req, res, next) => {
    req.inicio = process.hrtime.bigint();
    // req.path muda ao atravessar routers montados. Captura o caminho original
    // agora para nao registrar (nem vazar) o caminho relativo do router.
    const rotaOriginal = rotaSeguraParaLog(req.originalUrl.split("?")[0]);
    res.set("X-Request-Id", req.get("x-request-id")?.slice(0, 80) ?? crypto.randomUUID());
    res.on("finish", () => {
      const duracaoMs = Number(process.hrtime.bigint() - req.inicio) / 1e6;
      logger.info("requisicao", {
        metodo: req.method,
        rota: rotaOriginal,
        status: res.statusCode,
        duracao_ms: Math.round(duracaoMs),
        ip: req.ip,
      });
    });
    next();
  });

  app.use(origemPermitida);

  app.get("/api/health", async (req, res) => {
    try {
      await consultar("SELECT 1");
      res.json({ status: "ok", banco: "ok" });
    } catch {
      res.status(503).json({ status: "degradado", banco: "indisponivel" });
    }
  });

  // Limite generico (memoria, por IP/processo) antes de qualquer rota /api,
  // inclusive webhooks, autenticacao e checkout. Os limites por rota abaixo
  // sao persistidos no PostgreSQL e valem entre processos.
  app.use("/api", limitarRequisicoes);

  app.use(express.json({ limit: config.limites.corpoJson, verify: (req, _res, buffer) => {
    req.corpoBruto = buffer;
  } }));

  // Webhooks tem autenticacao propria (HMAC/token) e nao usam sessao.
  app.use("/api/webhooks", criarLimitador("webhooks"), rotasWebhooks);

  // Autenticacao: sessao opcional permite login/cadastro sem cookie.
  app.use("/api/auth", autenticarOpcional, protegerCsrf, rotasAutenticacao);
  app.use("/api/checkout", rotasCheckout);

  app.use("/api", autenticar, protegerCsrf);

  app.use("/api/planos", rotasPlanos);
  app.use("/api/clientes", rotasClientes);
  app.use("/api/assinaturas", rotasAssinaturas);
  app.use("/api/pagamentos", rotasPagamentos);

  app.use("/api/admin/planos", rotasAdminPlanos);
  app.use("/api/admin/clientes", rotasAdminClientes);
  app.use("/api/admin/assinaturas", rotasAdminAssinaturas);
  app.use("/api/admin/pagamentos", rotasAdminPagamentos);
  app.use("/api/admin/financeiro", rotasAdminFinanceiro);
  app.use("/api/admin/eventos", rotasAdminEventos);
  app.use("/api/admin/auditoria", rotasAuditoria);

  app.use("/api", (req, res) => {
    res.status(404).json({
      erro: { codigo: "nao_encontrado", mensagem: "Rota nao encontrada." },
    });
  });

  app.use(
    express.static(FRONTEND, {
      index: "index.html",
      extensions: ["html"],
      setHeaders: (res, caminho) => {
        if (caminho.endsWith(".html")) res.set("Cache-Control", "no-store");
      },
    })
  );

  const paginas = {
    "/entrar": "index.html",
    "/cadastro": "cadastro.html",
    "/app": "app.html",
    "/admin": "admin.html",
    "/checkout": "checkout.html",
    "/redefinir-senha": "redefinir-senha.html",
    "/verificar-email": "verificar-email.html",
  };

  for (const [rota, arquivo] of Object.entries(paginas)) {
    app.get(rota, (req, res) => res.sendFile(path.join(FRONTEND, arquivo)));
  }

  app.use((req, res) => {
    if (req.path.startsWith("/api/")) {
      return res.status(404).json({
        erro: { codigo: "nao_encontrado", mensagem: "Rota nao encontrada." },
      });
    }
    res.status(404).type("text/plain").send("Pagina nao encontrada.");
  });

  app.use((erro, req, res, next) => {
    if (res.headersSent) return next(erro);

    if (erro instanceof SyntaxError && "body" in erro) {
      return res.status(400).json({
        erro: { codigo: "json_invalido", mensagem: "Corpo JSON invalido." },
      });
    }

    if (!(erro instanceof AppError)) {
      logger.error("Erro nao tratado", {
        erro: erro.message,
        rota: req.path,
        metodo: req.method,
      });
    }

    const { status, corpo } = serializarErro(erro);
    res.status(status).json(corpo);
  });

  return app;
}
