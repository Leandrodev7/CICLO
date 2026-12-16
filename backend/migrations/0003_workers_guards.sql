-- Integridade financeira: transicoes permitidas no D1.
CREATE TRIGGER IF NOT EXISTS pagamentos_transicao_valida
BEFORE UPDATE OF situacao ON pagamentos
FOR EACH ROW
WHEN OLD.situacao <> NEW.situacao
BEGIN
  SELECT CASE
    WHEN OLD.situacao = 'pending'
      AND NEW.situacao NOT IN ('confirmed','overdue','failed','canceled')
      THEN RAISE(ABORT, 'Transicao de pagamento invalida')
    WHEN OLD.situacao = 'overdue'
      AND NEW.situacao NOT IN ('confirmed','canceled')
      THEN RAISE(ABORT, 'Transicao de pagamento invalida')
    WHEN OLD.situacao = 'failed'
      AND NEW.situacao NOT IN ('confirmed','overdue','canceled')
      THEN RAISE(ABORT, 'Transicao de pagamento invalida')
    WHEN OLD.situacao = 'confirmed' AND NEW.situacao <> 'refunded'
      THEN RAISE(ABORT, 'Pagamento confirmado e imutavel')
    WHEN OLD.situacao = 'refunded'
      THEN RAISE(ABORT, 'Pagamento estornado e terminal')
    WHEN OLD.situacao = 'canceled' AND NEW.situacao <> 'canceled'
      THEN RAISE(ABORT, 'Pagamento cancelado e terminal')
  END;
END;

CREATE TRIGGER IF NOT EXISTS pagamentos_campos_imutaveis
BEFORE UPDATE ON pagamentos
FOR EACH ROW
WHEN OLD.situacao IN ('confirmed','refunded')
BEGIN
  SELECT CASE
    WHEN NEW.valor_centavos <> OLD.valor_centavos
      OR NEW.assinatura_id <> OLD.assinatura_id
      OR NEW.cliente_id <> OLD.cliente_id
      OR NEW.periodo_inicio <> OLD.periodo_inicio
      OR NEW.periodo_fim <> OLD.periodo_fim
      OR NEW.confirmado_em IS NOT OLD.confirmado_em
      THEN RAISE(ABORT, 'Pagamento confirmado ou estornado e imutavel')
  END;
END;

CREATE TRIGGER IF NOT EXISTS pagamentos_sem_delete
BEFORE DELETE ON pagamentos
FOR EACH ROW
BEGIN
  SELECT RAISE(ABORT, 'Pagamentos nao podem ser excluidos fisicamente');
END;

CREATE TRIGGER IF NOT EXISTS assinaturas_transicao_valida
BEFORE UPDATE OF situacao ON assinaturas
FOR EACH ROW
WHEN OLD.situacao <> NEW.situacao
BEGIN
  SELECT CASE
    WHEN OLD.situacao = 'pending_checkout'
      AND NEW.situacao NOT IN ('active','canceled','expired')
      THEN RAISE(ABORT, 'Transicao de assinatura invalida')
    WHEN OLD.situacao = 'active'
      AND NEW.situacao NOT IN ('past_due','cancel_scheduled','canceled','expired')
      THEN RAISE(ABORT, 'Transicao de assinatura invalida')
    WHEN OLD.situacao = 'past_due'
      AND NEW.situacao NOT IN ('active','cancel_scheduled','canceled','expired')
      THEN RAISE(ABORT, 'Transicao de assinatura invalida')
    WHEN OLD.situacao = 'cancel_scheduled'
      AND NEW.situacao NOT IN ('canceled','expired')
      THEN RAISE(ABORT, 'Transicao de assinatura invalida')
    WHEN OLD.situacao IN ('canceled','expired')
      THEN RAISE(ABORT, 'Assinatura encerrada')
  END;
END;

CREATE TRIGGER IF NOT EXISTS assinaturas_campos_preservados
BEFORE UPDATE ON assinaturas
FOR EACH ROW
WHEN OLD.situacao IN ('canceled','expired')
BEGIN
  SELECT CASE
    WHEN NEW.cliente_id <> OLD.cliente_id
      OR NEW.plano_id <> OLD.plano_id
      OR NEW.preco_centavos <> OLD.preco_centavos
      OR NEW.periodicidade <> OLD.periodicidade
      THEN RAISE(ABORT, 'Assinatura encerrada e imutavel')
  END;
END;

CREATE TRIGGER IF NOT EXISTS assinaturas_sem_delete
BEFORE DELETE ON assinaturas
FOR EACH ROW
BEGIN
  SELECT RAISE(ABORT, 'Assinaturas nao podem ser excluidos fisicamente');
END;

CREATE TRIGGER IF NOT EXISTS eventos_sem_delete
BEFORE DELETE ON eventos_provedor
FOR EACH ROW
BEGIN
  SELECT RAISE(ABORT, 'Eventos nao podem ser excluidos fisicamente');
END;

CREATE TRIGGER IF NOT EXISTS auditoria_sem_update
BEFORE UPDATE ON auditoria
FOR EACH ROW
BEGIN
  SELECT RAISE(ABORT, 'Registros de auditoria sao imutaveis');
END;

CREATE TRIGGER IF NOT EXISTS auditoria_sem_delete
BEFORE DELETE ON auditoria
FOR EACH ROW
BEGIN
  SELECT RAISE(ABORT, 'Registros de auditoria sao imutaveis');
END;

-- D1 nao permite usar tabelas transacionais com o mesmo rol de PostgreSQL,
-- entao o aplicativo tambem usa updates condicionais abaixo das routes.
CREATE UNIQUE INDEX IF NOT EXISTS pagamentos_renovacao_unica
  ON pagamentos(assinatura_id, periodo_inicio);

CREATE UNIQUE INDEX IF NOT EXISTS pagamentos_id_externo_unico
  ON pagamentos(provedor, id_externo) WHERE id_externo IS NOT NULL;
