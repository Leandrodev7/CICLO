INSERT INTO planos (id,nome,descricao,preco_centavos,periodicidade,ativo,criado_em)
SELECT 'demo-plano-mensal-essencial','Essencial (demonstração)','Plano de exemplo para avaliação. Acompanha assinatura e histórico na área do cliente. Valor ilustrativo, sem cobrança real.',4900,'mensal',1,strftime('%Y-%m-%dT%H:%M:%fZ','now')
WHERE NOT EXISTS (SELECT 1 FROM planos WHERE id='demo-plano-mensal-essencial' OR lower(nome)=lower('Essencial (demonstração)'));
INSERT INTO planos (id,nome,descricao,preco_centavos,periodicidade,ativo,criado_em)
SELECT 'demo-plano-mensal-profissional','Profissional (demonstração)','Plano de exemplo para avaliação de equipes. Inclui gestão de assinatura e pagamentos no painel. Valor ilustrativo, sem cobrança real.',9900,'mensal',1,strftime('%Y-%m-%dT%H:%M:%fZ','now')
WHERE NOT EXISTS (SELECT 1 FROM planos WHERE id='demo-plano-mensal-profissional' OR lower(nome)=lower('Profissional (demonstração)'));
INSERT INTO planos (id,nome,descricao,preco_centavos,periodicidade,ativo,criado_em)
SELECT 'demo-plano-anual-empresas','Anual Empresas (demonstração)','Plano anual de exemplo para avaliação. Mesmos recursos com ciclo anual de referência. Valor ilustrativo, sem cobrança real.',99000,'anual',1,strftime('%Y-%m-%dT%H:%M:%fZ','now')
WHERE NOT EXISTS (SELECT 1 FROM planos WHERE id='demo-plano-anual-empresas' OR lower(nome)=lower('Anual Empresas (demonstração)'));
