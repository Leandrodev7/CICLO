import { config } from "../../config/index.js";
import { erroValidacao } from "../../shared/errors.js";
import * as simulador from "./simulator/provider.js";
import * as asaas from "./asaas/provider.js";

const PROVEDORES = Object.freeze({ simulator: simulador, asaas });

export function obterProvedor(nome = config.provedorPagamento) {
  const provedor = PROVEDORES[nome];
  if (!provedor) {
    throw erroValidacao("Provedor de pagamento desconhecido.", { provedor: "invalido" });
  }
  return provedor;
}

export function provedorAtivoEhSimulador() {
  return config.provedorPagamento === "simulator";
}

export { PROVEDORES };
