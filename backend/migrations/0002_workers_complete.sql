ALTER TABLE clientes ADD COLUMN atualizado_em TEXT;

ALTER TABLE planos ADD COLUMN atualizado_em TEXT;

ALTER TABLE assinaturas ADD COLUMN ativada_em TEXT;
ALTER TABLE assinaturas ADD COLUMN atualizado_em TEXT;

ALTER TABLE pagamentos ADD COLUMN cancelado_em TEXT;
ALTER TABLE pagamentos ADD COLUMN estornado_em TEXT;
ALTER TABLE pagamentos ADD COLUMN atualizado_em TEXT;
ALTER TABLE pagamentos ADD COLUMN token_checkout_hash TEXT;
ALTER TABLE pagamentos ADD COLUMN token_checkout_expira_em TEXT;
ALTER TABLE pagamentos ADD COLUMN token_checkout_usado_em TEXT;
CREATE INDEX IF NOT EXISTS pagamentos_assinatura_periodo_unico_idx
  ON pagamentos(assinatura_id, periodo_inicio);
CREATE UNIQUE INDEX IF NOT EXISTS pagamentos_token_checkout_idx
  ON pagamentos(token_checkout_hash) WHERE token_checkout_hash IS NOT NULL;

CREATE TABLE IF NOT EXISTS tokens_autenticacao (
  id TEXT PRIMARY KEY,
  usuario_id TEXT NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  finalidade TEXT NOT NULL CHECK (finalidade IN ('verificar_email','redefinir_senha')),
  token_hash TEXT NOT NULL,
  expira_em TEXT NOT NULL,
  usado_em TEXT,
  criado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS tokens_autenticacao_hash_unico ON tokens_autenticacao(token_hash);
CREATE INDEX IF NOT EXISTS tokens_autenticacao_usuario_idx ON tokens_autenticacao(usuario_id, finalidade);

CREATE TABLE IF NOT EXISTS mail_outbox (
  id TEXT PRIMARY KEY,
  para_email TEXT NOT NULL,
  assunto TEXT NOT NULL,
  texto TEXT NOT NULL,
  link TEXT NOT NULL,
  criado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

ALTER TABLE eventos_provedor ADD COLUMN ultimo_erro TEXT;
ALTER TABLE eventos_provedor ADD COLUMN resultado TEXT;
ALTER TABLE eventos_provedor ADD COLUMN processando_desde TEXT;
ALTER TABLE eventos_provedor ADD COLUMN recebido_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'));
ALTER TABLE eventos_provedor ADD COLUMN processado_em TEXT;

CREATE INDEX IF NOT EXISTS eventos_provedor_pendentes_idx
  ON eventos_provedor(situacao, proxima_tentativa_em);

CREATE TABLE IF NOT EXISTS mfa_tentativas (
  chave TEXT PRIMARY KEY,
  contador INTEGER NOT NULL DEFAULT 0,
  janela_inicio TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  bloqueado_ate TEXT,
  atualizado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
ALTER TABLE usuarios ADD COLUMN mfa_ultimo_passo INTEGER;
