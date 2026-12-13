-- P0: tokens de checkout com expiracao e uso unico.
--
-- Reversao manual (nao executada automaticamente):
--   DROP INDEX IF EXISTS pagamentos_token_checkout_idx;
--   ALTER TABLE pagamentos DROP COLUMN IF EXISTS token_checkout_usado_em;
--   ALTER TABLE pagamentos DROP COLUMN IF EXISTS token_checkout_expira_em;
--
-- A migracao e aditiva: nao remove nem reescreve pagamentos existentes.

ALTER TABLE pagamentos
  ADD COLUMN IF NOT EXISTS token_checkout_expira_em timestamptz,
  ADD COLUMN IF NOT EXISTS token_checkout_usado_em timestamptz;

CREATE INDEX IF NOT EXISTS pagamentos_token_checkout_idx
  ON pagamentos (token_checkout_hash)
  WHERE token_checkout_hash IS NOT NULL;

-- Compativel com registros existentes: tokens ja emitidos recebem validade
-- de 24h a partir da aplicacao desta migracao, preservando checkouts em
-- andamento sem deixa-los validos indefinidamente.
UPDATE pagamentos
   SET token_checkout_expira_em = now() + interval '24 hours'
 WHERE token_checkout_hash IS NOT NULL
   AND token_checkout_expira_em IS NULL
   AND token_checkout_usado_em IS NULL;
