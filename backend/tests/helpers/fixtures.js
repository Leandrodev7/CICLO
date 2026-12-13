import { consultar } from "./db.js";
import {
  gerarSegredoTotp,
  hashSenha,
  sha256,
} from "../../src/shared/security.js";

export const SENHA_PADRAO = "SenhaForte123!";

export async function criarClienteDireto({
  email,
  senha = SENHA_PADRAO,
  nome = "Cliente Teste",
  verificado = true,
  documento = null,
} = {}) {
  const hash = await hashSenha(senha);
  const { rows } = await consultar(
    `INSERT INTO usuarios (email, senha_hash, papel, email_verificado_em)
     VALUES ($1, $2, 'cliente', $3)
     RETURNING id`,
    [email, hash, verificado ? new Date() : null]
  );
  const usuarioId = rows[0].id;
  const cliente = await consultar(
    `INSERT INTO clientes (usuario_id, nome_completo, documento)
     VALUES ($1, $2, $3) RETURNING id`,
    [usuarioId, nome, documento]
  );
  return { usuarioId, clienteId: cliente.rows[0].id, email, senha };
}

export async function criarAdminDireto({
  email,
  senha = "AdminForte123!",
  segredo = gerarSegredoTotp(),
} = {}) {
  const hash = await hashSenha(senha);
  const { rows } = await consultar(
    `INSERT INTO usuarios
       (email, senha_hash, papel, email_verificado_em, mfa_segredo, mfa_habilitado)
     VALUES ($1, $2, 'admin', now(), $3, true)
     RETURNING id`,
    [email, hash, segredo]
  );
  return { usuarioId: rows[0].id, email, senha, segredo };
}

export async function criarPlanoDireto({
  nome = `Plano ${Math.random().toString(36).slice(2, 8)}`,
  precoCentavos = 4900,
  periodicidade = "mensal",
  ativo = true,
  descricao = "Plano de teste",
} = {}) {
  const { rows } = await consultar(
    `INSERT INTO planos (nome, descricao, preco_centavos, periodicidade, ativo)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [nome, descricao, precoCentavos, periodicidade, ativo]
  );
  return rows[0];
}

export async function clienteDoUsuario(usuarioId) {
  const { rows } = await consultar("SELECT id FROM clientes WHERE usuario_id = $1", [
    usuarioId,
  ]);
  return rows[0]?.id ?? null;
}

export async function inserirToken(usuarioId, finalidade, token, minutos = 30) {
  await consultar(
    `INSERT INTO tokens_autenticacao (usuario_id, finalidade, token_hash, expira_em)
     VALUES ($1, $2, $3, now() + ($4 || ' minutes')::interval)`,
    [usuarioId, finalidade, sha256(token), String(minutos)]
  );
}

export async function pagamentoDoToken(token) {
  const { rows } = await consultar(
    "SELECT * FROM pagamentos WHERE token_checkout_hash = $1",
    [sha256(token)]
  );
  return rows[0] ?? null;
}

// O token de checkout nao e devolvido em campo proprio: ele vive na URL.
export function tokenDoCheckout(url) {
  if (typeof url !== "string") return null;
  try {
    return new URL(url, "http://127.0.0.1").searchParams.get("token");
  } catch {
    return null;
  }
}
