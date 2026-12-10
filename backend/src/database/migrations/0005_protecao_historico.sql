-- Assinaturas e eventos compoem o historico financeiro: sem exclusao fisica.
CREATE OR REPLACE FUNCTION ciclo_sem_exclusao_financeira() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Registros financeiros nao podem ser excluidos fisicamente'
    USING ERRCODE = 'check_violation';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER assinaturas_sem_delete
  BEFORE DELETE ON assinaturas
  FOR EACH ROW EXECUTE FUNCTION ciclo_sem_exclusao_financeira();

CREATE TRIGGER eventos_provedor_sem_delete
  BEFORE DELETE ON eventos_provedor
  FOR EACH ROW EXECUTE FUNCTION ciclo_sem_exclusao_financeira();
