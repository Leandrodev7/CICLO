CREATE TABLE eventos_provedor (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provedor text NOT NULL,
  id_evento_externo text NOT NULL,
  tipo text NOT NULL,
  payload jsonb NOT NULL,
  assinatura_valida boolean NOT NULL,
  situacao text NOT NULL DEFAULT 'pending'
    CHECK (situacao IN ('pending', 'processing', 'processed', 'failed', 'ignored')),
  tentativas integer NOT NULL DEFAULT 0,
  ultimo_erro text,
  resultado text,
  proxima_tentativa_em timestamptz NOT NULL DEFAULT now(),
  processando_desde timestamptz,
  recebido_em timestamptz NOT NULL DEFAULT now(),
  processado_em timestamptz,
  UNIQUE (provedor, id_evento_externo)
);

CREATE INDEX eventos_provedor_pendentes_idx
  ON eventos_provedor (situacao, proxima_tentativa_em)
  WHERE situacao IN ('pending', 'failed');
CREATE INDEX eventos_provedor_recentes_idx ON eventos_provedor (recebido_em DESC);

CREATE TABLE auditoria (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ator_usuario_id uuid REFERENCES usuarios (id) ON DELETE SET NULL,
  ator_papel text,
  acao text NOT NULL,
  entidade_tipo text NOT NULL,
  entidade_id text,
  metadados jsonb NOT NULL DEFAULT '{}'::jsonb,
  ip inet,
  criado_em timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX auditoria_criado_idx ON auditoria (criado_em DESC);
CREATE INDEX auditoria_entidade_idx ON auditoria (entidade_tipo, entidade_id);

CREATE TABLE chaves_idempotencia (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  usuario_id uuid NOT NULL REFERENCES usuarios (id) ON DELETE CASCADE,
  chave text NOT NULL,
  metodo text NOT NULL,
  caminho text NOT NULL,
  hash_requisicao text NOT NULL,
  resposta_status integer NOT NULL,
  resposta_corpo jsonb NOT NULL,
  criado_em timestamptz NOT NULL DEFAULT now(),
  UNIQUE (usuario_id, chave)
);

CREATE INDEX chaves_idempotencia_criado_idx ON chaves_idempotencia (criado_em);
