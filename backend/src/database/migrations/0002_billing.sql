CREATE TABLE clientes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  usuario_id uuid NOT NULL UNIQUE REFERENCES usuarios (id) ON DELETE RESTRICT,
  nome_completo text NOT NULL CHECK (length(btrim(nome_completo)) >= 3),
  documento text,
  telefone text,
  situacao text NOT NULL DEFAULT 'ativo' CHECK (situacao IN ('ativo', 'inativo')),
  criado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER clientes_atualizado_em
  BEFORE UPDATE ON clientes
  FOR EACH ROW EXECUTE FUNCTION ciclo_atualizar_em();

CREATE TABLE planos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nome text NOT NULL CHECK (length(btrim(nome)) >= 2),
  descricao text NOT NULL DEFAULT '',
  preco_centavos bigint NOT NULL CHECK (preco_centavos > 0),
  periodicidade text NOT NULL CHECK (periodicidade IN ('mensal', 'anual')),
  ativo boolean NOT NULL DEFAULT true,
  criado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX planos_nome_unico ON planos (lower(nome));
CREATE INDEX planos_ativos_idx ON planos (ativo) WHERE ativo;

CREATE TRIGGER planos_atualizado_em
  BEFORE UPDATE ON planos
  FOR EACH ROW EXECUTE FUNCTION ciclo_atualizar_em();

CREATE TABLE assinaturas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cliente_id uuid NOT NULL REFERENCES clientes (id) ON DELETE RESTRICT,
  plano_id uuid NOT NULL REFERENCES planos (id) ON DELETE RESTRICT,
  situacao text NOT NULL CHECK (situacao IN (
    'pending_checkout', 'active', 'past_due', 'cancel_scheduled', 'canceled', 'expired'
  )),
  plano_nome text NOT NULL,
  preco_centavos bigint NOT NULL CHECK (preco_centavos > 0),
  periodicidade text NOT NULL CHECK (periodicidade IN ('mensal', 'anual')),
  periodo_inicio timestamptz,
  periodo_fim timestamptz,
  cancelar_no_fim boolean NOT NULL DEFAULT false,
  ativada_em timestamptz,
  cancelada_em timestamptz,
  encerrada_em timestamptz,
  criado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  CHECK (periodo_fim IS NULL OR periodo_inicio IS NULL OR periodo_fim > periodo_inicio),
  CHECK (situacao NOT IN ('active', 'past_due', 'cancel_scheduled') OR periodo_inicio IS NOT NULL)
);

CREATE UNIQUE INDEX assinaturas_uma_aberta_por_cliente
  ON assinaturas (cliente_id)
  WHERE situacao IN ('pending_checkout', 'active', 'past_due', 'cancel_scheduled');

CREATE INDEX assinaturas_status_idx ON assinaturas (situacao);
CREATE INDEX assinaturas_periodo_fim_idx ON assinaturas (periodo_fim)
  WHERE situacao IN ('active', 'past_due', 'cancel_scheduled');

CREATE TRIGGER assinaturas_atualizado_em
  BEFORE UPDATE ON assinaturas
  FOR EACH ROW EXECUTE FUNCTION ciclo_atualizar_em();

CREATE TABLE pagamentos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cliente_id uuid NOT NULL REFERENCES clientes (id) ON DELETE RESTRICT,
  assinatura_id uuid NOT NULL REFERENCES assinaturas (id) ON DELETE RESTRICT,
  valor_centavos bigint NOT NULL CHECK (valor_centavos > 0),
  situacao text NOT NULL CHECK (situacao IN (
    'pending', 'confirmed', 'overdue', 'failed', 'canceled', 'refunded'
  )),
  vencimento date NOT NULL,
  periodo_inicio timestamptz NOT NULL,
  periodo_fim timestamptz NOT NULL,
  confirmado_em timestamptz,
  cancelado_em timestamptz,
  estornado_em timestamptz,
  provedor text NOT NULL,
  id_externo text,
  token_checkout_hash text,
  criado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  CHECK (periodo_fim > periodo_inicio),
  CHECK (situacao <> 'confirmed' OR confirmado_em IS NOT NULL)
);

CREATE UNIQUE INDEX pagamentos_assinatura_periodo_unico
  ON pagamentos (assinatura_id, periodo_inicio);
CREATE UNIQUE INDEX pagamentos_provedor_externo_unico
  ON pagamentos (provedor, id_externo) WHERE id_externo IS NOT NULL;
CREATE INDEX pagamentos_cliente_idx ON pagamentos (cliente_id, criado_em DESC);
CREATE INDEX pagamentos_status_idx ON pagamentos (situacao);
CREATE INDEX pagamentos_vencimento_idx ON pagamentos (vencimento) WHERE situacao IN ('pending', 'overdue');

CREATE TRIGGER pagamentos_atualizado_em
  BEFORE UPDATE ON pagamentos
  FOR EACH ROW EXECUTE FUNCTION ciclo_atualizar_em();
