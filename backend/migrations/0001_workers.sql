CREATE TABLE IF NOT EXISTS usuarios (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  senha_hash TEXT NOT NULL,
  papel TEXT NOT NULL CHECK (papel IN ('admin', 'cliente')),
  email_verificado_em TEXT,
  mfa_segredo TEXT,
  mfa_habilitado INTEGER NOT NULL DEFAULT 0,
  trocar_senha INTEGER NOT NULL DEFAULT 0,
  desativado_em TEXT,
  criado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  atualizado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS usuarios_email_unico ON usuarios(lower(email));

CREATE TABLE IF NOT EXISTS clientes (
  id TEXT PRIMARY KEY,
  usuario_id TEXT NOT NULL UNIQUE REFERENCES usuarios(id) ON DELETE CASCADE,
  nome_completo TEXT NOT NULL,
  documento TEXT,
  telefone TEXT,
  situacao TEXT NOT NULL DEFAULT 'ativo' CHECK (situacao IN ('ativo','inativo')),
  criado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS sessoes (
  id TEXT PRIMARY KEY,
  usuario_id TEXT NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  csrf_token TEXT NOT NULL,
  mfa_verificado INTEGER NOT NULL DEFAULT 1,
  ip TEXT,
  user_agent TEXT,
  criada_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  vista_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  expira_em TEXT NOT NULL,
  revogada_em TEXT
);
CREATE INDEX IF NOT EXISTS sessoes_usuario_idx ON sessoes(usuario_id);

CREATE TABLE IF NOT EXISTS limites_tentativas (
  chave TEXT PRIMARY KEY,
  contador INTEGER NOT NULL DEFAULT 0,
  janela_inicio TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  bloqueado_ate TEXT,
  atualizado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS planos (
  id TEXT PRIMARY KEY,
  nome TEXT NOT NULL,
  descricao TEXT NOT NULL DEFAULT '',
  preco_centavos INTEGER NOT NULL CHECK (preco_centavos > 0),
  periodicidade TEXT NOT NULL CHECK (periodicidade IN ('mensal','anual')),
  ativo INTEGER NOT NULL DEFAULT 1,
  criado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS planos_nome_unico ON planos(lower(nome));

CREATE TABLE IF NOT EXISTS assinaturas (
  id TEXT PRIMARY KEY,
  cliente_id TEXT NOT NULL REFERENCES clientes(id),
  plano_id TEXT NOT NULL REFERENCES planos(id),
  situacao TEXT NOT NULL,
  plano_nome TEXT NOT NULL,
  preco_centavos INTEGER NOT NULL CHECK (preco_centavos > 0),
  periodicidade TEXT NOT NULL,
  periodo_inicio TEXT,
  periodo_fim TEXT,
  cancelar_no_fim INTEGER NOT NULL DEFAULT 0,
  criada_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  cancelada_em TEXT,
  encerrada_em TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS assinaturas_uma_aberta_por_cliente
  ON assinaturas(cliente_id)
  WHERE situacao IN ('pending_checkout','active','past_due','cancel_scheduled');

CREATE TABLE IF NOT EXISTS pagamentos (
  id TEXT PRIMARY KEY,
  cliente_id TEXT NOT NULL REFERENCES clientes(id),
  assinatura_id TEXT NOT NULL REFERENCES assinaturas(id),
  valor_centavos INTEGER NOT NULL CHECK (valor_centavos > 0),
  situacao TEXT NOT NULL,
  vencimento TEXT NOT NULL,
  periodo_inicio TEXT NOT NULL,
  periodo_fim TEXT NOT NULL,
  confirmado_em TEXT,
  provedor TEXT NOT NULL DEFAULT 'simulator',
  id_externo TEXT,
  criado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS pagamentos_provedor_externo_unico
  ON pagamentos(provedor, id_externo) WHERE id_externo IS NOT NULL;

CREATE TABLE IF NOT EXISTS eventos_provedor (
  id TEXT PRIMARY KEY,
  provedor TEXT NOT NULL,
  id_evento_externo TEXT NOT NULL,
  tipo TEXT NOT NULL,
  payload TEXT NOT NULL DEFAULT '{}',
  assinatura_valida INTEGER NOT NULL,
  situacao TEXT NOT NULL DEFAULT 'pending',
  tentativas INTEGER NOT NULL DEFAULT 0,
  proxima_tentativa_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  criado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS eventos_provedor_unico ON eventos_provedor(provedor,id_evento_externo);

CREATE TABLE IF NOT EXISTS auditoria (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ator_usuario_id TEXT,
  ator_papel TEXT,
  acao TEXT NOT NULL,
  entidade_tipo TEXT NOT NULL,
  entidade_id TEXT,
  metadados TEXT NOT NULL DEFAULT '{}',
  ip TEXT,
  criado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS chaves_idempotencia (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario_id TEXT NOT NULL,
  chave TEXT NOT NULL,
  metodo TEXT NOT NULL,
  caminho TEXT NOT NULL,
  hash_requisicao TEXT NOT NULL,
  resposta_status INTEGER NOT NULL,
  resposta_corpo TEXT NOT NULL,
  criado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(usuario_id, chave)
);
