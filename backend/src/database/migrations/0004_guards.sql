-- Regras de integridade que precisam sobreviver a qualquer cliente do banco.

CREATE OR REPLACE FUNCTION ciclo_validar_transicao_pagamento() RETURNS trigger AS $$
DECLARE
  permitidas text[];
BEGIN
  IF NEW.situacao = OLD.situacao THEN
    RETURN NEW;
  END IF;

  permitidas := CASE OLD.situacao
    WHEN 'pending' THEN ARRAY['confirmed', 'overdue', 'failed', 'canceled']
    WHEN 'overdue' THEN ARRAY['confirmed', 'canceled']
    WHEN 'failed' THEN ARRAY['confirmed', 'overdue', 'canceled']
    WHEN 'confirmed' THEN ARRAY['refunded']
    ELSE ARRAY[]::text[]
  END;

  IF NOT (NEW.situacao = ANY (permitidas)) THEN
    RAISE EXCEPTION 'Transicao de pagamento invalida: % -> %', OLD.situacao, NEW.situacao
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER pagamentos_transicao_valida
  BEFORE UPDATE OF situacao ON pagamentos
  FOR EACH ROW EXECUTE FUNCTION ciclo_validar_transicao_pagamento();

CREATE OR REPLACE FUNCTION ciclo_proteger_pagamento() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Pagamentos nao podem ser excluidos fisicamente'
      USING ERRCODE = 'check_violation';
  END IF;

  IF OLD.situacao IN ('confirmed', 'refunded') THEN
    IF NEW.valor_centavos <> OLD.valor_centavos
       OR NEW.assinatura_id <> OLD.assinatura_id
       OR NEW.cliente_id <> OLD.cliente_id
       OR NEW.periodo_inicio <> OLD.periodo_inicio
       OR NEW.periodo_fim <> OLD.periodo_fim
       OR NEW.confirmado_em IS DISTINCT FROM OLD.confirmado_em THEN
      RAISE EXCEPTION 'Pagamento confirmado ou estornado e imutavel'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  IF OLD.situacao = 'refunded' THEN
    RAISE EXCEPTION 'Pagamento estornado e terminal'
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER pagamentos_protegidos
  BEFORE UPDATE OR DELETE ON pagamentos
  FOR EACH ROW EXECUTE FUNCTION ciclo_proteger_pagamento();

CREATE OR REPLACE FUNCTION ciclo_validar_transicao_assinatura() RETURNS trigger AS $$
DECLARE
  permitidas text[];
BEGIN
  IF NEW.situacao = OLD.situacao THEN
    RETURN NEW;
  END IF;

  permitidas := CASE OLD.situacao
    WHEN 'pending_checkout' THEN ARRAY['active', 'canceled', 'expired']
    WHEN 'active' THEN ARRAY['past_due', 'cancel_scheduled', 'canceled', 'expired']
    WHEN 'past_due' THEN ARRAY['active', 'cancel_scheduled', 'canceled', 'expired']
    WHEN 'cancel_scheduled' THEN ARRAY['canceled', 'expired']
    ELSE ARRAY[]::text[]
  END;

  IF NOT (NEW.situacao = ANY (permitidas)) THEN
    RAISE EXCEPTION 'Transicao de assinatura invalida: % -> %', OLD.situacao, NEW.situacao
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER assinaturas_transicao_valida
  BEFORE UPDATE OF situacao ON assinaturas
  FOR EACH ROW EXECUTE FUNCTION ciclo_validar_transicao_assinatura();

CREATE OR REPLACE FUNCTION ciclo_auditoria_imutavel() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Registros de auditoria sao imutaveis'
    USING ERRCODE = 'check_violation';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER auditoria_sem_update_delete
  BEFORE UPDATE OR DELETE ON auditoria
  FOR EACH ROW EXECUTE FUNCTION ciclo_auditoria_imutavel();

CREATE TRIGGER auditoria_sem_truncate
  BEFORE TRUNCATE ON auditoria
  FOR EACH STATEMENT EXECUTE FUNCTION ciclo_auditoria_imutavel();
