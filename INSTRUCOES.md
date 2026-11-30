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

## Estado atual (ETAPA 3)
- Correções e 27 testes da Etapa 1 preservados.
- API local com `GET /`, `GET /api/health`, `POST /api/produtos/`, `GET /api/produtos/`, `GET /api/produtos/sku/{sku}`, `GET /api/produtos/codigo-barras/{codigo_barras}` e `GET /api/produtos/{produto_id}`.
- SKU obrigatório, normalizado em maiúsculas, com 3 a 40 caracteres e apenas letras, números e hífen.
- Código de barras opcional; valor vazio ou apenas espaços é tratado como ausente.
- IDs opcionais aceitos somente quando positivos.
- Campos não previstos no schema são rejeitados com HTTP 422.
- Erros 422 padronizados em `detail`, com `type`, `loc` e `msg`, sem expor os dados recebidos.
- Cadastro responde com HTTP 201; SKU duplicado responde com HTTP 409 no mesmo formato de `detail`.
- Referência inválida de categoria, marca ou fabricante responde com HTTP 422 padronizado, sem expor os dados recebidos.
- Estrutura de resposta do cadastro preservada, sem exposição do ID do registro criado.
- Persistência com SQLAlchemy e Alembic; a aplicação usa o repositório SQL e o repositório em memória é usado nos testes de API.
- Configuração de conexão por `DATABASE_URL` ou variáveis `POSTGRES_*`, sem credenciais no código.
- `.env.example` criado sem credenciais reais; `.env` protegido por `.gitignore`.
- Tabelas planejadas: `categorias`, `marcas`, `fabricantes` e `produtos`, com foreign keys, `UNIQUE(sku)`, checks e índices.
- Migration inicial `0001_cria_tabelas.py` aplicada; banco principal na revisão `0001`.
- Consultas disponíveis: listagem com filtros combináveis por SKU, código de barras, nome, categoria, marca e fabricante.
- A pesquisa por nome usa `casefold()` em memória e `ILIKE` no SQL; a equivalência é garantida para ASCII/português e pode diferir em outros idiomas.
- Em caso de códigos de barras repetidos, a consulta exata retorna o registro de menor ID.
- `itens` e `total` são lidos em duas consultas; sob escrita concorrente podem refletir instantes ligeiramente diferentes.
- Paginação com `limit` (padrão 20, de 1 a 100) e `offset` (padrão 0); `total` considera os filtros, mas não a paginação.
- Ordenação permitida somente por `id`, `sku`, `nome`, `criado_em` e `atualizado_em`, nas direções `asc` e `desc`, com desempate por ID.
- Consultas inexistentes respondem HTTP 404; parâmetros inválidos respondem HTTP 422 padronizado, sem expor valores recebidos.
- Suíte anterior da Etapa 2: 65 testes aprovados. Após a Etapa 3: 102 testes aprovados e nenhum ignorado.

## Banco local: procedimento
1. PostgreSQL local instalado e em execução, com autorização explícita (concluído na Etapa 2).
2. Dependências declaradas em `backend/requirements.txt` instaladas.
3. Copiar `backend/.env.example` para `backend/.env`.
4. Preencher `POSTGRES_HOST`, `POSTGRES_PORT`, `POSTGRES_DB`, `POSTGRES_USER` e `POSTGRES_PASSWORD`, ou informar `DATABASE_URL`.
5. Criar o banco local `macchina_engine` (nome alterável em `.env`).
6. Executar, dentro de `backend/`: `alembic upgrade head`.
7. Para os testes de integração, definir `MACCHINA_TEST_DATABASE_URL` apontando para um banco local de teste.
8. Executar: `python -B -m unittest discover -s tests -p "test_*.py"`.
9. Nenhum teste está ignorado atualmente; os testes de integração usam exclusivamente `macchina_engine_teste` com a role `macchina_teste`.

## Ainda planejado
- Cadastro das entidades de referência `categorias`, `marcas` e `fabricantes` antes de usar IDs em produtos.
- Atualização e exclusão de produtos (criação e consulta já disponíveis).
- Frontend em HTML, CSS e JavaScript (diretório `frontend/` vazio).
- Controle de acesso por perfil, com permissões verificadas no backend.
- Compatibilidade veicular confirmada, movimentações de estoque com operação e motivo e orçamentos que não reduzem estoque.
- Documentação técnica adicional em `docs/` (diretório vazio).

## Ambiente e pendências
- PostgreSQL local: instalado, com `macchina_engine` para a aplicação e `macchina_engine_teste` para os testes.
- Migrações: `0001_cria_tabelas.py` aplicada; a Etapa 3 não alterou schema, índices nem constraints.
- Autenticação e autorização: nenhuma implementada.
- Atualização e exclusão de produtos, estoque, orçamentos e compatibilidade veicular: nenhuma regra implementada.

## Orientação para ferramentas de IA
- Usar modo de análise para diagnósticos; alterações somente em etapas autorizadas.
- Não editar, criar ou excluir arquivos sem autorização.
- Apresentar diagnósticos com caminhos dos arquivos.
- Explicar problemas e sugerir soluções.
- Não afirmar que algo foi testado sem executar o teste.
- Não modificar a arquitetura por iniciativa própria.
