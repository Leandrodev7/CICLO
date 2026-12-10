CREATE OR REPLACE FUNCTION ciclo_atualizar_em() RETURNS trigger AS $$
BEGIN
  NEW.atualizado_em = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TABLE usuarios (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL,
  senha_hash text NOT NULL,
  papel text NOT NULL CHECK (papel IN ('admin', 'cliente')),
  email_verificado_em timestamptz,
  mfa_segredo text,
  mfa_habilitado boolean NOT NULL DEFAULT false,
  mfa_ultimo_passo integer,
  trocar_senha boolean NOT NULL DEFAULT false,
  desativado_em timestamptz,
  criado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX usuarios_email_unico ON usuarios (lower(email));
CREATE INDEX usuarios_papel_idx ON usuarios (papel) WHERE desativado_em IS NULL;

CREATE TRIGGER usuarios_atualizado_em
  BEFORE UPDATE ON usuarios
  FOR EACH ROW EXECUTE FUNCTION ciclo_atualizar_em();

CREATE TABLE sessoes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  usuario_id uuid NOT NULL REFERENCES usuarios (id) ON DELETE CASCADE,
  token_hash text NOT NULL,
  csrf_token text NOT NULL,
  mfa_verificado boolean NOT NULL DEFAULT true,
  ip inet,
  user_agent text,
  criada_em timestamptz NOT NULL DEFAULT now(),
  vista_em timestamptz NOT NULL DEFAULT now(),
  expira_em timestamptz NOT NULL,
  revogada_em timestamptz
);

CREATE UNIQUE INDEX sessoes_token_unico ON sessoes (token_hash);
CREATE INDEX sessoes_usuario_idx ON sessoes (usuario_id) WHERE revogada_em IS NULL;

CREATE TABLE tokens_autenticacao (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  usuario_id uuid NOT NULL REFERENCES usuarios (id) ON DELETE CASCADE,
  finalidade text NOT NULL CHECK (finalidade IN ('verificar_email', 'redefinir_senha')),
  token_hash text NOT NULL,
  expira_em timestamptz NOT NULL,
  usado_em timestamptz,
  criado_em timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX tokens_autenticacao_hash_unico ON tokens_autenticacao (token_hash);
CREATE INDEX tokens_autenticacao_usuario_idx ON tokens_autenticacao (usuario_id, finalidade);

CREATE TABLE limites_tentativas (
  chave text PRIMARY KEY,
  contador integer NOT NULL DEFAULT 0,
  janela_inicio timestamptz NOT NULL DEFAULT now(),
  bloqueado_ate timestamptz,
  atualizado_em timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX limites_tentativas_bloqueio_idx ON limites_tentativas (bloqueado_ate)
  WHERE bloqueado_ate IS NOT NULL;
