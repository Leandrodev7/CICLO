# INSTRUÇÕES DO PROJETO MACCHINA ENGINE

## Objetivo
Desenvolver um sistema profissional de gerenciamento de estoque para uma loja de autopeças de médio porte.

## Regras obrigatórias
- O sistema não terá inteligência artificial integrada.
- Não alterar arquivos sem autorização expressa.
- Não apagar, substituir ou renomear arquivos sem autorização.
- Fazer backup antes de alterações importantes.
- Preservar tudo que já estiver funcionando.
- Não criar versões duplicadas ou pastas desnecessárias.
- Trabalhar em etapas pequenas, verificáveis e documentadas.
- Não inventar regras de negócio nem compatibilidades veiculares.

## Arquitetura planejada
- Frontend: HTML, CSS e JavaScript.
- Backend: Python com FastAPI.
- Banco de dados: PostgreSQL.
- Comunicação: API REST.
- Controle de acesso por perfil de usuário.
- Testes automatizados.

## Regras de negócio
- Cada produto terá um SKU interno único e obrigatório.
- Código de barras será opcional.
- Marca e fabricante serão informações separadas.
- Compatibilidade veicular deverá ser cadastrada com informação confirmada.
- Toda movimentação de estoque deverá registrar sua operação e motivo.
- Orçamentos não reduzem o estoque.
- Permissões deverão ser verificadas no backend.

## Estado atual
- Ambiente virtual Python configurado.
- FastAPI e Uvicorn instalados.
- API local criada.
- Schema inicial de produtos criado.
- Validação de SKU implementada.
- Endpoint provisório de cadastro criado.
- Seis testes automatizados da validação de SKU aprovados.
- PostgreSQL ainda não instalado nem conectado.

## Orientação para ferramentas de IA
- Inicialmente, trabalhar somente em modo de análise.
- Não editar, criar ou excluir arquivos sem autorização.
- Apresentar diagnósticos com caminhos dos arquivos.
- Explicar problemas e sugerir soluções.
- Não afirmar que algo foi testado sem executar o teste.
- Não modificar a arquitetura por iniciativa própria.
