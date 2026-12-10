# MACCHINA ENGINE — Design Técnico de Expansão

Data original: 2026-12-02  
Revisão técnica: 2026-12-02 (v4 — auditoria integral e segunda leitura independente)  
Responsável técnico: Professor (condução local)  
Status original (2026-12-02): **AUDITORIA INTEGRAL CONCLUÍDA, DESIGN AGUARDANDO APROVAÇÃO HUMANA**  
Situação atual (2026-12-04): **DOCUMENTO HISTÓRICO — a implementação posterior já ocorreu no working tree, ainda sem commit.**

> Este é um documento de análise, planejamento e documentação da etapa de design de 2026-12-02. Naquela etapa, nenhuma funcionalidade havia sido implementada, nenhuma migration havia sido criada ou executada e nenhum código, banco, configuração funcional, autenticação, autorização ou dependência havia sido alterado. A implementação posterior ocorreu: frontend, migration `0003_operacoes.py` e módulos de referências, estoque, veículos, compatibilidade e orçamentos estão no working tree e foram auditados em 2026-12-04 (ver `.opencode/RELATORIO-AUDITORIA-FINAL-20261204.md`). O conteúdo e as decisões originais deste documento são preservados como registro histórico; ele não descreve o estado atual do projeto.

> **Nota de 2026-12-07:** as decisões humanas da §12.3 foram registradas pelo proprietário. As decisões 1, 3, 4, 5, 6, 7, 8, 9 e 10 estão encerradas; a decisão 2 permanece aberta. Este registro é documental e não alterou código, banco, migrations, testes ou configurações.

> **Estado atual do código (2026-12-08):** a implementação evoluiu além do escopo histórico deste design e o head de migrations é `0005` (`0004_unicidade_codigo_barras.py` e `0005_tentativas_login.py`). Consulte `INSTRUCOES.md` para o estado operacional atual; as referências a `0001`–`0003` abaixo descrevem o desenho original.

> **Nota de 2026-12-10 (preparação para publicação):** o head de migrations é `0006_troca_senha_obrigatoria.py`. A suíte padrão registra **371 executados, 301 aprovados e 70 ignorados** e a suíte PostgreSQL opt-in registra **371 executados, 371 aprovados e 0 ignorados** (execução de 2026-12-08). Este documento continua sendo **registro histórico de design**; para o estado real consulte `README.md` e `INSTRUCOES.md`.

### Histórico de revisões

| Versão | Data | Alteração |
|---|---|---|
| v1 | 2026-12-02 | Design inicial da expansão |
| v2 | 2026-12-02 | Correção da estratégia de estoque e idempotência; reclassificação da migration e do rollback; snapshot e versionamento de orçamentos; desativação auditada; unicidade de veículos por índice de expressão; reforço de AppSec, LGPD e testes; ampliação das decisões humanas pendentes |
| v3 | 2026-12-02 | Auditoria integral contra o código real; correção do escopo global da chave de idempotência; bloqueio de `TRUNCATE`; histórico de veículos; integridade de referências na desativação; correção de `ON DELETE CASCADE` em itens; limites numéricos e de tamanho; criação de orçamento apenas como rascunho; distinção entre permissões do banco e mapa em memória; CSRF/CORS; matriz de rastreabilidade; segunda leitura independente |
| v4 | 2026-12-02 | Nova auditoria integral contra todos os arquivos do backend e testes; correção da contradição de snapshot de preço/quantidade em orçamentos; rollback explícito em replay/conflito de estoque para evitar linha órfã; FK composta de origem de movimentação; normalização `btrim` em `ux_veiculos_chave`; alinhamento de `produto_nome` (`String(150)`) e preservação do contrato de `ProdutoResposta`; conflito 409 em dupla desativação/reativação; impacto em `test_produto_sql.py` e `alembic check`; middleware de headers/cache para `StaticFiles`; avaliação de Marco Civil da Internet; inclusão de alternativas e momento decisório em §12.3; segunda auditoria independente |
| v5 | 2026-12-07 | Registro final das decisões humanas da §12.3: encerradas as decisões 1, 3, 4, 5, 6, 7, 8, 9 e 10; decisão 2 mantida aberta. Sem alteração de código, banco, migrations, testes ou configurações. |

### Classificação das afirmações deste documento

Para evitar ambiguidade, cada afirmação relevante é classificada implicitamente em uma destas categorias:

- **Fato confirmado por inspeção:** verificado diretamente no código, migrations, testes ou configuração existentes.
- **Proposta técnica:** decisão de engenharia deste documento, ainda não implementada nem testada.
- **Decisão pendente:** depende de aprovação humana e não foi inventada nem presumida.

Nenhum teste foi executado nesta revisão. Nenhuma solução descrita como proposta deve ser tratada como validada. Esta revisão v3 confrontou o documento com o código existente e corrigiu as contradições encontradas; a segunda leitura independente está registrada em §2.7.

---

## 1. Escopo e regras desta entrega

### 1.1 Escopo aprovado para planejamento

Expandir o MACCHINA ENGINE com:

- cadastro de entidades de referência, incluindo categorias, marcas, fabricantes e fornecedores;
- atualização e exclusão controlada de produtos;
- estoque fundamentado em movimentações auditáveis;
- veículos e compatibilidade veicular confirmada;
- orçamentos com preços históricos e sem impacto no estoque;
- frontend estático integrado à API;
- ampliação de permissões por domínio e operação;
- estratégia de testes, segurança e recuperação.

### 1.2 Regras inegociáveis observadas

- Não implementar funcionalidades.
- Não alterar código existente.
- Não criar ou executar migrations.
- Não alterar banco de dados, tabelas ou registros.
- Não instalar, atualizar ou remover dependências.
- Não modificar autenticação, autorização ou configurações.
- Não executar commit, push ou deploy.
- Não criar dados fictícios nem popular compatibilidades veiculares.
- Não substituir funcionalidades existentes.
- Preservar integralmente o funcionamento atual.
- Não modificar `INSTRUCOES.md` para marcar itens como implementados.

### 1.3 Única escrita realizada

Nesta revisão foi alterado somente este documento. Antes da alteração, foi criado backup integral em:

`C:\Users\Lenovo Inc\AppData\Local\Temp\macchina-design-auditoria2-20261202-124120.md`

O backup tem 119.149 bytes e SHA-256 `6BBAD79A2D8322FAFF2D2D388CB35BA51D0E4A693975DF55804849E277C357D5`; foi lido após a cópia para confirmar a integridade.

Backups anteriores permanecem disponíveis em:

`C:\Users\Lenovo Inc\AppData\Local\Temp\macchina-design-auditoria-20261202-121239.md`  
`C:\Users\Lenovo Inc\AppData\Local\Temp\macchina-design-revisao-20261202-120001.md`  
`C:\Users\Lenovo Inc\AppData\Local\Temp\macchina-design-backup-20261202-113602.md`

### 1.4 Fora de escopo

- Implementação de qualquer rota, tela, tabela ou migration.
- Definição das regras de negócio que, à época, estavam pendentes na §12.3; o registro final posterior está consolidado naquela seção.
- Execução de suíte de testes, inclusive os testes destrutivos com opt-in.
- Correção do trecho desatualizado de `INSTRUCOES.md`; a correção documental oficial deverá ocorrer em etapa própria, com autorização.

---

## 2. Auditoria do estado real

### 2.1 Arquivos efetivamente inspecionados

**Documentação e estrutura**

- `INSTRUCOES.md`
- `docs/superpowers/specs/2026-12-02-macchina-engine-conclusao-design.md`
- estrutura de diretórios `backend/`, `backend/app/`, `backend/tests/`, `backend/migrations/`, `frontend/`

**Configuração e infraestrutura**

- `backend/alembic.ini`
- `backend/requirements.txt`
- `backend/.env.example`
- `backend/app/config.py`
- `backend/app/db/base.py`
- `backend/app/db/session.py`
- `backend/migrations/env.py`
- `backend/migrations/script.py.mako`

**Modelos e schemas**

- `backend/app/models/produto.py`
- `backend/app/models/identidade.py`
- `backend/app/schemas/produto.py`
- `backend/app/schemas/identidade.py`

**API, serviços e repositórios**

- `backend/app/main.py`
- `backend/app/api/deps.py`
- `backend/app/api/produtos.py`
- `backend/app/api/auth.py`
- `backend/app/api/usuarios.py`
- `backend/app/services/produto_service.py`
- `backend/app/services/autorizacao.py`
- `backend/app/services/seguranca.py`
- `backend/app/services/identidade_service.py`
- `backend/app/cli.py`
- `backend/app/repositories/produto_repository.py`
- `backend/app/repositories/produto_sql.py`
- `backend/app/repositories/identidade_repository.py`
- `backend/app/repositories/identidade_sql.py`

**Migrations**

- `backend/migrations/versions/0001_cria_tabelas.py`
- `backend/migrations/versions/0002_identidade.py`

**Testes**

- `backend/tests/test_config.py`
- `backend/tests/test_config_alembic.py`
- `backend/tests/test_config_isolamento.py`
- `backend/tests/test_validacao_url_teste.py`
- `backend/tests/test_produto_service.py`
- `backend/tests/test_produto_repository.py`
- `backend/tests/test_produto_sql.py`
- `backend/tests/test_produto_sql_consulta.py`
- `backend/tests/test_produtos_api.py`
- `backend/tests/test_produtos_consulta_api.py`
- `backend/tests/test_autenticacao_api.py`
- `backend/tests/test_identidade_sql.py`

Também foi confirmado que `frontend/` está vazio.

### 2.2 Funcionalidades confirmadas por leitura do código

**API e domínio de produtos**

- `GET /` e `GET /api/health` estão implementados em `backend/app/main.py`.
- `POST /api/produtos/` está implementado com HTTP 201.
- Consultas disponíveis: listagem, `GET /api/produtos/{id}`, `GET /api/produtos/sku/{sku}` e `GET /api/produtos/codigo-barras/{codigo_barras}`.
- SKU é obrigatório, normalizado para maiúsculas, validado por `normalizar_sku()` e protegido por `uq_produtos_sku`.
- Código de barras é opcional; valor vazio ou apenas espaços vira `None`.
- IDs opcionais de categoria, marca e fabricante devem ser positivos.
- Schemas usam `extra="forbid"`.
- Erros 422 são padronizados pelo handler de `RequestValidationError` em `main.py`, com `type`, `loc` e `msg`, sem incluir `input`.
- SKU duplicado retorna 409.
- Referência inválida retorna 422 padronizado.
- Listagem tem filtros combináveis, paginação `limit`/`offset`, `total` e ordenação por whitelist com desempate por ID.
- Repositório em memória e repositório SQL existem e são usados, respectivamente, em testes de API e integração.

**Identidade e acesso**

- Tabelas `papeis`, `permissoes`, `papel_permissao`, `usuarios` e `sessoes` existem na migration `0002`.
- Senhas usam Argon2id por `argon2-cffi`, com hash `$argon2id$`.
- Sessões são opacas; apenas o hash SHA-256 do token é gravado.
- Tokens expiram em 30 minutos e são revogados em logout e desativação de usuário.
- Login inválido, senha inválida e usuário inativo retornam a mesma resposta 401.
- Usuário inexistente também executa verificação contra hash falso, reduzindo diferença de tempo observável.
- Limite de tentativas existe, porém em memória, por processo; a chave atual combina `login` e IP de origem.
- `POST /api/auth/login` é público.
- `GET /api/auth/me`, `POST /api/auth/logout`, rotas de produtos e rotas de usuários exigem token.
- No repositório SQL, permissões vêm do banco pelo papel do usuário; no repositório em memória usado pelos testes de API, o mapa `PERMISSOES_POR_PAPEL` de `app/services/autorizacao.py` precisa ser mantido em sincronia com o seed da migration.
- A API não aceita lista de permissões enviada pelo cliente.
- CLI local cria o primeiro administrador e recupera acesso administrativo sem senha padrão.
- Último administrador ativo não pode ser desativado nem rebaixado pela API.

**Banco e migrações**

- `0001` cria `categorias`, `marcas`, `fabricantes` e `produtos`.
- `0002` cria identidade e semeia papéis/permissões iniciais.
- `env.py` usa `Base.metadata` e importa os módulos `app.models.identidade` e `app.models.produto`.
- Configuração aceita `DATABASE_URL` ou variáveis `POSTGRES_*`, sem credenciais no código.
- `AMBIENTE_INICIAL` captura o ambiente antes de `load_dotenv()`, protegendo o opt-in destrutivo contra variáveis colocadas em `.env`.

**Testes**

- Existem 12 arquivos de teste cobrindo configuração, SKU, repositório em memória, API de produtos, consulta de produtos, autenticação, autorização, CLI, comparação estática modelo ↔ migration e integração SQL condicionada a opt-in.
- A documentação histórica registra 138 testes sem opt-in e 142 com opt-in. Essa contagem **não foi reexecutada nesta revisão** e não deve ser tratada como evidência atual.

### 2.3 Itens classificados como “Ainda planejado” em `INSTRUCOES.md`

Confirmados como pendentes pela leitura do código:

1. Cadastro das entidades de referência `categorias`, `marcas` e `fabricantes` por API — as tabelas existem, mas não há routers para CRUD.
2. Atualização e exclusão de produtos — só existem criação e consulta.
3. Frontend em HTML/CSS/JavaScript — `frontend/` está vazio.
4. Ampliação de permissões para estoque, movimentações, ajustes e orçamentos — catálogo atual cobre apenas `produto:ler`, `produto:criar` e `usuario:gerenciar`.
5. Compatibilidade veicular confirmada — não há tabelas, modelos, rotas nem dados.
6. Movimentações de estoque com operação e motivo — não há tabelas, modelos, rotas nem serviço.
7. Orçamentos que não reduzem estoque — não há tabelas, modelos, rotas nem serviço.
8. Documentação técnica adicional em `docs/` — diretório estava vazio antes deste documento.
9. `fornecedores` não aparece em `INSTRUCOES.md`, nem em modelos, schemas, migrations ou testes. Sua inclusão neste design decorre de solicitação explícita na auditoria atual.

### 2.4 Divergências e pontos de atenção

- `INSTRUCOES.md` diz, em um trecho, que o banco principal está na revisão `0001`; o mesmo arquivo registra a migration `0002`. Estado real de código: existem `0001` e `0002`.
- A contagem de testes em `INSTRUCOES.md` é histórica e depende de ambiente; nenhum número deve ser afirmado sem execução atual.
- `INSTRUCOES.md` afirma que o diretório `frontend/` está vazio — confirmado.
- `INSTRUCOES.md` não menciona `fornecedores`; a auditoria atual solicitou explicitamente esse cadastro.
- Não existe campo de preço em `Produto`. A origem do preço do orçamento é o valor digitado e congelado no item, conforme decisão 1 registrada na §12.3.
- `codigo_barras` não possui constraint de unicidade; a consulta exata atual retorna o registro de menor ID quando há repetição. O design não altera essa limitação nesta fase e não pode tratar o código de barras como identificador único.
- O estado Git contém alterações preexistentes da fase de identidade. Nenhuma foi realizada nesta etapa de design.
- A versão v1 deste documento classificava a migration `0003` como “reversível” e a `chave_operacao` como opcional. Ambas as afirmações foram corrigidas na v2 (§4.5 e §5.3).

### 2.5 Correções incorporadas na revisão v2

- Estoque: estratégia segura para criação concorrente da primeira linha; `chave_operacao` obrigatória; repetição idempotente; rejeição de mesma chave com dados diferentes; conferência e reconstrução do saldo; imutabilidade do histórico no banco; inventário inicial por movimentação identificada.
- Migration `0003`: separação entre reversão estrutural, rollback destrutivo, recuperação por backup e correção por nova migration; proibição de downgrade destrutivo como procedimento normal em produção.
- Orçamentos: snapshot obrigatório de nome e SKU do produto; subtotal persistido; versionamento de orçamentos enviados/aprovados; risco documentado de edição irrestrita.
- Desativação: campos de usuário, data, motivo e histórico para produtos e referências; bloqueio de desativação de produto com saldo positivo; preservação do histórico.
- Veículos: suficiência de atributos registrada como pendência; comportamento de vínculos na desativação; unicidade por índice único de expressão, não por constraint com expressão.
- Segurança: XSS, CSP, cache de respostas sensíveis, limitação do controle de tentativas, auditoria e retenção.
- Decisões humanas: ampliadas de 7 para 10, com impacto e itens bloqueados.

### 2.6 Correções incorporadas na auditoria integral v3

A auditoria confrontou cada seção com o código real e encontrou os problemas abaixo. A coluna “gravidade” classifica o impacto técnico no design, não a existência de falha em produção.

| # | Gravidade | Problema encontrado | Correção aplicada |
|---|---|---|---|
| 1 | Alto | A unicidade de `chave_operacao` era por `(produto_id, chave_operacao)`, mas o texto afirmava que a chave não poderia ser reutilizada em outro produto. A constraint não garantia essa regra. | Unicidade global em `chave_operacao`; replay e conflito passam a ser decididos no escopo global. |
| 2 | Alto | Trigger `BEFORE UPDATE OR DELETE` não bloqueia `TRUNCATE`, embora o critério de aceitação exigisse bloqueio de `TRUNCATE`. | Trigger `BEFORE TRUNCATE ... FOR EACH STATEMENT` em cada tabela histórica, além de grants restritos. |
| 3 | Alto | Veículos não tinham tabela de histórico, apesar de a desativação/reativação exigir usuário, data e motivo. | Nova tabela `veiculo_historico`, com eventos e trigger append-only. |
| 4 | Alto | `orcamento_itens.orcamento_id` usava `ON DELETE CASCADE`, contradizendo a regra de nunca apagar orçamento fisicamente e podendo apagar itens em caso de exclusão indevida. | FK alterada para `ON DELETE RESTRICT`; exclusão continua lógica por status. |
| 5 | Alto | `Numeric(14,2)` para subtotal podia transbordar com `quantidade` inteira e preço máximo; não havia faixa validada. | Subtotal em `Numeric(18,2)`, faixas explícitas de quantidade e preço e cálculo com `Decimal`. |
| 6 | Alto | `POST /api/orcamentos` aceitava `status` arbitrário, permitindo criar orçamento já `aprovado` e contornar o fluxo. | Criação aceita somente `rascunho`; qualquer outro status retorna 422 até decisão humana. |
| 7 | Alto | O documento dizia que permissões vêm do banco, mas o repositório em memória usa `PERMISSOES_POR_PAPEL` fixo. Novas permissões funcionariam no SQL e falhariam nos testes de API. | Separação explícita entre fonte SQL e mapa em memória, com obrigação de manter ambos sincronizados. |
| 8 | Médio | Desativar categoria, marca ou fabricante referenciada por produto ativo não tinha regra, permitindo produto ativo apontando para referência inativa. | Desativação bloqueada com 409 enquanto houver produto ativo vinculado; reativação explícita. |
| 9 | Médio | `descricao` do item não tinha regra clara de snapshot; podia ficar vazia mesmo havendo descrição no produto. | Item grava descrição informada ou, quando omitida, copia a descrição do produto no momento da elaboração. |
| 10 | Médio | Produto e veículo tinham desativação, mas não havia rota explícita de reativação; a reativação ficava implícita. | Rotas `POST .../reativar` para produto e veículo, com permissão e histórico. |
| 11 | Médio | `DELETE` com motivo obrigatório não definia como o motivo seria transportado. | Corpo JSON explícito no `DELETE`; motivo nunca em query string para não vazar em log. |
| 12 | Médio | `UNIQUE(orcamento_id, produto_id)` impedia duas linhas do mesmo produto, decisão comercial não confirmada. | Constraint removida; duplicidade de linhas fica permitida e a consolidação é decisão de negócio, não regra inventada. |
| 13 | Médio | Domínios de `acao`, `status` e `entidade` não tinham `CHECK` em todas as tabelas históricas. | Checks de domínio adicionados; `versao >= 1` e hash hexadecimal validados. |
| 14 | Médio | `downgrade()` não previa remover triggers nem a função `fn_bloquear_alteracao_historico`. | Ordem de downgrade inclui triggers, função, índices e colunas. |
| 15 | Médio | O limitador usa chave `login\|IP`; variar o login contorna o limite por IP. | Limitação documentada; proposta de limite adicional por IP, sem implementar dependência. |
| 16 | Médio | CSRF e CORS não estavam avaliados explicitamente. | Registrado: autenticação por `Authorization`, sem cookie, CSRF não aplicável; CORS desabilitado por padrão e mesma origem. |
| 17 | Médio | Textos livres (`motivo`, `fonte`, `observacao`) não tinham limite máximo, permitindo payload excessivo. | Limites máximos técnicos propostos, com validação Pydantic e `CHECK`. |
| 18 | Baixo | Resumo de índices ainda listava a unicidade de item por produto. | Tabela de constraints atualizada. |
| 19 | Baixo | Havia referência a “última verificação” do cluster sem verificação nesta revisão. | Afirmação substituída por “não verificado nesta revisão”. |
| 20 | Baixo | Faltava matriz de rastreabilidade requisito → decisão → tabela → critério → teste → status. | Matriz criada em §9.5. |
| 21 | Alto | Todos os `CHECK` de motivo/observação usavam apenas `length(btrim(...))`; com `NULL`, a expressão resulta em `NULL` e o PostgreSQL aceita o check, permitindo desativação sem motivo. | `IS NOT NULL` adicionado à constraint geral `ck_<tabela>_desativacao` e às quatro constraints de motivo no histórico (produto, veículo, referência e compatibilidade). |

Nenhuma dessas correções foi implementada em código, migration ou banco; todas são propostas documentais. Nenhum teste foi executado.

### 2.7 Correções incorporadas na auditoria integral v4

Na nova auditoria integral confrontando a v3 com todos os arquivos reais de `backend/app/`, `backend/migrations/`, `backend/tests/` e `INSTRUCOES.md`, foram identificados e corrigidos os problemas adicionais abaixo:

| # | Gravidade | Problema encontrado | Correção aplicada |
|---|---|---|---|
| 1 | Alto | Contradição direta em §5.5: o texto afirmava que o cliente não podia enviar `preco_unitario` e `quantidade` divergentes do produto, embora `Produto` não possua preço nem quantidade. | Esclarecido que o cliente envia `produto_id`, `quantidade`, `preco_unitario` e `descricao` opcional; apenas `produto_nome`, `produto_sku` e `subtotal` são preenchidos/calculados exclusivamente pelo servidor (`extra="forbid"`). |
| 2 | Alto | Em §5.3.1, se uma requisição perdesse na corrida da `chave_operacao` ou falhasse após o `INSERT INTO estoques ... ON CONFLICT DO NOTHING`, apenas `ROLLBACK TO SAVEPOINT` deixaria uma linha órfã `estoques(saldo=0)` sem movimentação. | Exigido `ROLLBACK` completo da transação externa em qualquer replay ou erro (409/422); `ativo = true` passa a ser validado somente após checar idempotência (após o lock do produto). |
| 3 | Alto | `TestComparacaoEstaticaModeloMigration` em `backend/tests/test_produto_sql.py` compara `Produto.__table__` por AST exclusivamente contra `0001_cria_tabelas.py`; adicionar campos de desativação a `Produto` na `0003` quebraria esse teste existente. | Registrado em §4.1, §9.1, §10 e §13 que a etapa da `0003` deve evoluir o comparador estático para consolidar `0001 + 0003` (sem alterar `0001`). |
| 4 | Alto | `movimentacoes_estoque.movimentacao_origem_id` previa no texto pertencer ao mesmo produto, mas não havia garantia relacional no schema contra origem de outro produto ou autorreferência. | Adicionados `UNIQUE (id, produto_id)` (`uq_movimentacoes_id_produto`), FK composta `(movimentacao_origem_id, produto_id)` e `ck_movimentacoes_origem_diferente`. |
| 5 | Médio | Dupla desativação (`DELETE` em registro já inativo) ou dupla reativação (`POST .../reativar` em registro já ativo) não tinha código definido, podendo sobrescrever `desativado_em`/`motivo_desativacao` e duplicar histórico. | Definido retorno `409` sem escrita adicional para dupla desativação e dupla reativação em referências, produtos, veículos e compatibilidades. |
| 6 | Médio | `ux_veiculos_chave` usava `lower(marca)` sem `btrim()`, e não havia `ck_veiculos_versao`; espaços nas bordas ou string vazia poderiam divergir da normalização do schema. | Normalização com `btrim` em `ux_veiculos_chave` e `ix_veiculos_modelo`, mais `ck_veiculos_versao` e normalização de string vazia para `NULL` no schema. |
| 7 | Médio | `orcamento_itens.produto_nome` estava `String(200)` enquanto `produtos.nome` na `0001` é `String(150)`; faltava `min_length=1` / limite máximo de itens no orçamento; sequência de numeração da `versao` e `motivo` no `DELETE` de orçamento estavam implícitos. | `produto_nome` alinhado a `String(150)`, exigido `1 <= len(itens) <= 200`, detalhada a sequência de `versao` (snapshot `v` antes de incrementar para `v+1`), `motivo_revisao` obrigatório em `enviado` (422) e `motivo` obrigatório em `DELETE /api/orcamentos/{id}`. |
| 8 | Médio | `ProdutoResposta` atual omite `criado_em`/`atualizado_em` (exigido por `test_resposta_de_consulta_nao_expoe_timestamps`) e `CadastroValidadoResponse` omite `id`; faltava explicitar preservação desses contratos e as rotas `GET .../historico` de produtos, referências e veículos. | Explicitada preservação de `ProdutoValidado` e omissão de timestamps em `ProdutoResposta`; adicionadas rotas `GET .../historico` com permissão `:ler`. |
| 9 | Médio | `StaticFiles` em `main.py` não injeta CSP nem `Cache-Control: no-cache`, e `RequestValidationError` / `ValueError` em novos schemas precisam proibir interpolação de entrada nas mensagens; `_LIMITADOR` não prevê descarte de chaves expiradas nem proxy reverso. | Definido middleware HTTP em `main.py` para CSP, headers e cache; regra de não interpolar entrada em `ValueError`; melhoria proposta para `_LIMITADOR` e nota sobre `X-Forwarded-For`. |
| 10 | Médio | `downgrade()` incluía `TRUNCATE` desnecessário antes de `DROP TABLE` e omitia drop explícito de FKs/CHECKs aditivos nas tabelas existentes; §4.2 listava `fornecedores` (tabela nova) junto das existentes; `ck_<tabela>_desativacao` não tinha teto de 500 caracteres. | Removido `TRUNCATE` do `downgrade()`, incluída remoção de FKs/CHECKs/índices aditivos no passo 7, separada `fornecedores` como tabela nova em §4.3 e adicionado `BETWEEN 3 AND 500` em `ck_<tabela>_desativacao`. |
| 11 | Médio | `alembic check` pode divergir se índices funcionais/parciais (`ux_veiculos_chave`, `ix_veiculos_modelo`, `uq_compatibilidades_ativas`) forem criados apenas via `op.execute` sem espelho em `Base.metadata`. | Exigido espelhamento dos índices funcionais e parciais em `__table_args__` dos modelos SQLAlchemy. |
| 12 | Baixo | Faltava avaliação explícita do Marco Civil da Internet (Lei nº 12.965/2014) em §8.6 e faltavam as colunas **Alternativas possíveis** e **Momento em que a decisão será necessária** na tabela §12.3. | Marco Civil incluído em §8.6 e colunas obrigatórias adicionadas à tabela §12.3. |

Nenhuma dessas correções foi implementada em código, migration ou banco; todas são propostas documentais. Nenhum teste do MACCHINA ENGINE foi executado nesta revisão.

### 2.8 Segunda leitura independente

Após as correções da v4, o documento foi relido integralmente como auditor independente. Foram verificados: aplicação integral das correções da v4, ausência de contradições novas, consistência de nomes de tabelas, colunas, constraints e índices, compatibilidade com `0001`/`0002` e com os testes existentes em `backend/tests/`, verificabilidade dos critérios de aceitação, cobertura dos testes especificados, controles de AppSec/LGPD/Marco Civil, separação e completude das pendências humanas, dependências do roadmap, referências cruzadas e ausência de afirmações não comprovadas.

Resultado: todas as correções da v4 foram confirmadas na segunda leitura independente; as referências cruzadas e a matriz de rastreabilidade foram atualizadas; nenhum teste do projeto foi executado e nenhuma alteração foi feita fora deste documento. A validação documental e de integridade está registrada em §15.

---

## 3. Arquitetura e limites de camadas

Direção principal: **extensão incremental do backend atual com frontend estático integrado**. Não há necessidade técnica comprovada para microsserviços.

| Camada | Responsabilidade | Depende de | Limites |
|---|---|---|---|
| `app/main.py` | Registro de routers, handler global de validação, raiz, health, headers de segurança e, na implementação futura, montagem do frontend | FastAPI, routers | Não conter regras de negócio |
| `app/api/` | Traduzir HTTP ↔ casos de uso; autenticação, autorização, códigos de status e formato de erro | `deps.py`, schemas, serviços e repositórios | Não acumular regras de cálculo nem acessar SQL diretamente |
| `app/schemas/` | Validar entrada e formatar saída; `extra="forbid"`; normalizações simples | Pydantic | Não consultar banco |
| `app/services/` | Regras de domínio: SKU, saldo, idempotência, total de orçamento, confirmação de compatibilidade, desativação | Repositórios via protocolo | Não depender de FastAPI |
| `app/repositories/` | Persistência em memória para testes e SQL para aplicação; transações, locks e tratamento de conflito | SQLAlchemy, modelos | Não decidir política de autorização |
| `app/models/` | Definição declarativa das tabelas e constraints | SQLAlchemy | Espelhar as migrations |
| `migrations/` | Evolução versionada do schema | Alembic | Proposta `0003` não executada nesta etapa |
| `frontend/` | Interface estática, chamadas à API, controle visual de acesso | HTML/CSS/JS puro | Nenhuma decisão de permissão no cliente |

**Dependências externas:** manter as já declaradas em `backend/requirements.txt`. Não há previsão de nova biblioteca para esta expansão; `StaticFiles` já faz parte do FastAPI. Qualquer necessidade de armazenamento compartilhado para rate limit (§8.4) depende de decisão e autorização separadas.

**Ponto de integração de autorização:** o repositório SQL lê permissões de `papeis`/`permissoes`/`papel_permissao`; o repositório em memória usado nos testes de API usa o mapa fixo de `app/services/autorizacao.py`. Toda nova permissão deve ser incluída nos dois lugares, além do seed da migration. O backend continua sendo a única fonte de decisão; o frontend apenas oculta controles.

**Comunicação:** o frontend será servido pela mesma origem da API. Não será habilitado CORS amplo; se houver necessidade futura de origem separada, a lista permitida deverá ser explícita e autorizada. A autenticação usa `Authorization: Bearer`, não cookie de sessão, portanto CSRF não se aplica ao desenho atual; essa conclusão muda se cookies forem introduzidos.

---

## 4. Modelo de dados proposto — migration `0003_operacoes.py`

> Proposta apenas. A migration não foi criada nem executada.

### 4.1 Compatibilidade com `0001` e `0002`

- `0003` deve ter `down_revision = "0002"`.
- Todas as mudanças em tabelas existentes são aditivas.
- Nenhuma constraint ou coluna existente é removida em `upgrade()`.
- Novos códigos de permissão são inseridos com `ON CONFLICT DO NOTHING`.
- Novos vínculos papel/permissão são inseridos por `SELECT` com `ON CONFLICT DO NOTHING`.
- `env.py` deverá importar os novos módulos de modelos somente na etapa de implementação.
- Constraints, índices e chaves estrangeiras devem ser nomeados explicitamente, seguindo o padrão de `0001` e `0002`.
- Índices únicos de expressão devem ser criados com `op.create_index(..., unique=True, postgresql_where=...)` ou `op.execute(...)`, nunca como constraint `UNIQUE` com expressão, e **devem ser espelhados em `__table_args__`** dos modelos SQLAlchemy para que `alembic check` não acuse divergência.
- Antes de criar índices únicos sobre dados existentes, a migration deve executar consultas de verificação e abortar a transação se houver duplicidade, em vez de falhar parcialmente. O mesmo vale para `lower(btrim(nome))` se essa unicidade vier a ser adotada.
- **Impacto em `backend/tests/test_produto_sql.py`:** `TestComparacaoEstaticaModeloMigration` atualmente compara `Produto.__table__` por AST exclusivamente com `0001_cria_tabelas.py`. Quando `Produto` receber as colunas e constraints aditivas da `0003` na etapa de implementação, esse teste deverá ser atualizado para consolidar o estado acumulado `0001 + 0003` (sem jamais editar `0001`).
- A migration inteira deve executar em uma transação. Índices criados com `op.create_index` bloqueiam escrita durante a criação; para o volume inicial previsto, isso é aceitável, mas a janela deve ser informada na etapa de implantação.

### 4.2 Alterações aditivas em tabelas existentes

Campos de desativação aplicados às tabelas existentes `produtos`, `categorias`, `marcas` e `fabricantes` (a tabela nova `fornecedores` já nasce com essas colunas em §4.3):

| Coluna | Tipo | Regra |
|---|---|---|
| `ativo` | `Boolean NOT NULL DEFAULT true` | Desativação lógica |
| `desativado_por_usuario_id` | `BigInteger NULL`, FK `usuarios.id`, `ON DELETE RESTRICT` | Quem desativou |
| `desativado_em` | `DateTime(timezone=True) NULL` | Quando desativou |
| `motivo_desativacao` | `Text NULL` | Por que desativou; obrigatório quando `ativo = false` |

Constraint por tabela, com nome `ck_<tabela>_desativacao` (e FK `fk_<tabela>_desativado_por_usuario_id`):

```sql
(
  ativo = true
  AND desativado_por_usuario_id IS NULL
  AND desativado_em IS NULL
  AND motivo_desativacao IS NULL
)
OR
(
  ativo = false
  AND desativado_por_usuario_id IS NOT NULL
  AND desativado_em IS NOT NULL
  AND motivo_desativacao IS NOT NULL
  AND length(btrim(motivo_desativacao)) BETWEEN 3 AND 500
)
```

Índice adicional na tabela `produtos`: `ix_produtos_ativo` em `(ativo)` para acelerar filtros padrão de ativos. `categorias`, `marcas` e `fabricantes` continuam sem `criado_em`/`atualizado_em` por compatibilidade mínima com a `0001`; suas alterações são auditadas em `referencia_historico`.

Observação sobre `orcamentos`: `orcamentos` é tabela **nova** criada em §4.3 (não preexistente em `0001`/`0002`), nascendo com `versao Integer NOT NULL DEFAULT 1` e `ck_orcamentos_versao` (`versao >= 1`).

`UNIQUE(nome)` continua válido em categorias, marcas, fabricantes e fornecedores. A unicidade é exata após `trim`, com a colação padrão do PostgreSQL; comparação case-insensitive não é prometida por esta fase e deve ser decidida antes de criar índice funcional. `UNIQUE(sku)` continua válido em produtos. Não se propõe remoção física desses registros enquanto houver histórico.

A coluna `ativo` entra com `server_default true` e `NOT NULL`, preenchendo os registros existentes sem reescrever dados manualmente. A constraint de desativação usa `NOT VALID` apenas se a migration precisar validar dados legados em janela separada; no banco novo, deve ser criada já validada.

### 4.3 Novas tabelas

#### `fornecedores`

- `id`: `BigInteger`, PK, autoincrement.
- `nome`: `String(120)`, obrigatório, único (`uq_fornecedores_nome`), com `trim` e check `ck_fornecedores_nome` (`length(btrim(nome)) BETWEEN 2 AND 120`).
- `ativo`, `desativado_por_usuario_id`, `desativado_em`, `motivo_desativacao` e `ck_fornecedores_desativacao` conforme §4.2.
- `criado_em`, `atualizado_em`: `DateTime(timezone=True)`, `server_default now()`.
- Sem FK em `produtos` nesta fase. Não há vínculo fornecedor ↔ produto nesta etapa, conforme decisão 9 registrada na §12.3.

#### `estoques`

- `produto_id`: `BigInteger`, PK e FK para `produtos.id` (`fk_estoques_produto_id`, `ON DELETE RESTRICT`).
- `saldo`: `Integer`, obrigatório, `>= 0` (`ck_estoques_saldo_nao_negativo`).
- `atualizado_em`: `DateTime(timezone=True)`, `server_default now()`.
- Cardinalidade: 1:1 com produto.
- É cache transacional do saldo; a fonte auditável é `movimentacoes_estoque`.
- A linha é criada com `saldo = 0` e atualizada somente dentro da transação que insere a movimentação correspondente; em qualquer erro ou replay, o `ROLLBACK` impede linha órfã sem movimentação.

#### `movimentacoes_estoque`

- `id`: `BigInteger`, PK.
- `produto_id`: FK para `produtos.id` (`RESTRICT`).
- `tipo`: `String(20)`, obrigatório, domínio `entrada|saida|ajuste|inventario` (`ck_movimentacoes_tipo`).
- `quantidade`: `Integer`, obrigatório.
  - `entrada` e `saida`: magnitude `> 0`.
  - `ajuste`: saldo final desejado, `>= 0`.
  - `inventario`: saldo inicial conferido, `>= 0`; permitido apenas como primeira movimentação do produto.
- `saldo_anterior`: `Integer`, obrigatório, `>= 0`.
- `saldo_posterior`: `Integer`, obrigatório, `>= 0`.
- `motivo`: `Text`, obrigatório, com `btrim` entre 3 e 500 caracteres.
- `usuario_id`: FK para `usuarios.id` (`RESTRICT`).
- `criado_em`: `DateTime(timezone=True)`, `server_default now()`.
- `chave_operacao`: `String(80)`, **obrigatória**, com `btrim` entre 8 e 80 caracteres.
- `dados_hash`: `String(64)`, obrigatória; SHA-256 hexadecimal dos dados canônicos da operação.
- `movimentacao_origem_id`: FK opcional usada em correções por movimentação compensatória; por integridade composta, referencia `(id, produto_id)` da própria tabela (`fk_movimentacoes_origem_mesmo_produto`, `ON DELETE RESTRICT`), garantindo no banco que a origem pertence ao mesmo produto.
- Constraints:
  - `ck_movimentacoes_tipo`: `tipo IN ('entrada','saida','ajuste','inventario')`.
  - `ck_movimentacoes_quantidade`: `(tipo IN ('entrada','saida') AND quantidade > 0) OR (tipo IN ('ajuste','inventario') AND quantidade >= 0)`.
  - `ck_movimentacoes_saldos`: `saldo_anterior >= 0 AND saldo_posterior >= 0`.
  - `ck_movimentacoes_motivo`: `length(btrim(motivo)) BETWEEN 3 AND 500`.
  - `ck_movimentacoes_chave`: `length(btrim(chave_operacao)) BETWEEN 8 AND 80`.
  - `ck_movimentacoes_hash`: `dados_hash ~ '^[0-9a-f]{64}$'`.
  - `ck_movimentacoes_origem_diferente`: `movimentacao_origem_id IS NULL OR movimentacao_origem_id <> id`.
  - `ck_movimentacoes_coerencia`: garante a aritmética do saldo:
    ```sql
    (tipo = 'entrada'  AND saldo_posterior = saldo_anterior + quantidade)
    OR (tipo = 'saida' AND saldo_posterior = saldo_anterior - quantidade)
    OR (tipo IN ('ajuste','inventario') AND saldo_posterior = quantidade)
    ```
  - `uq_movimentacoes_chave_operacao`: UNIQUE global em `(chave_operacao)`.
  - `uq_movimentacoes_id_produto`: UNIQUE em `(id, produto_id)` para suportar a FK composta de `movimentacao_origem_id`.
- Índices: `ix_movimentacoes_produto_id`, `ix_movimentacoes_tipo`, `ix_movimentacoes_criado_em`, `ix_movimentacoes_usuario_id`.
- Histórico: tabela append-only; correções são novas movimentações, nunca `UPDATE` ou `DELETE`.
- A primeira movimentação de um produto deve ter `saldo_anterior = 0`; isso é garantido pelo serviço e verificado por teste, porque a constraint não consegue identificar a primeira linha sem consulta adicional.

#### `veiculos`

- `id`: `BigInteger`, PK.
- `marca`: `String(120)`, obrigatória.
- `modelo`: `String(120)`, obrigatório.
- `versao`: `String(120)`, opcional (string vazia ou apenas espaços é normalizada para `NULL` no schema).
- `ano_inicio`, `ano_fim`: `Integer`, obrigatórios.
- `ativo` e campos de desativação conforme §4.2.
- `criado_em`, `atualizado_em`: `DateTime(timezone=True)`, `server_default now()`.
- Checks:
  - `ck_veiculos_anos`: `ano_inicio BETWEEN 1900 AND 2100 AND ano_fim BETWEEN 1900 AND 2100 AND ano_fim >= ano_inicio`.
  - `ck_veiculos_desativacao` conforme §4.2.
  - `ck_veiculos_marca`: `length(btrim(marca)) BETWEEN 2 AND 120`.
  - `ck_veiculos_modelo`: `length(btrim(modelo)) BETWEEN 1 AND 120`.
  - `ck_veiculos_versao`: `versao IS NULL OR length(btrim(versao)) BETWEEN 1 AND 120`.
- Unicidade lógica por **índice único de expressão**, não por constraint, espelhado no modelo `Veiculo`:
  ```sql
  CREATE UNIQUE INDEX ux_veiculos_chave
  ON veiculos (
    lower(btrim(marca)),
    lower(btrim(modelo)),
    COALESCE(lower(btrim(versao)), ''),
    ano_inicio,
    ano_fim
  );
  ```
  O nome `ux_` diferencia índice de expressão de constraint `UNIQUE`. O PostgreSQL não aceita `COALESCE` em constraint `UNIQUE` convencional; a implementação correta é índice de expressão.
- Índice `ix_veiculos_modelo` em `lower(btrim(modelo))`.
- Atributos como motorização, geração, código FIPE e versão detalhada **não** são adicionados; os atributos atuais foram mantidos conforme decisão 10 registrada na §12.3.

#### `veiculo_historico`

- `id`: `BigInteger`, PK.
- `veiculo_id`: FK para `veiculos.id` (`RESTRICT`).
- `acao`: `String(30)`, domínio `criado|atualizado|desativado|reativado` (`ck_veiculo_historico_acao`).
- `usuario_id`: FK para `usuarios.id` (`RESTRICT`).
- `criado_em`: `DateTime(timezone=True)`, `server_default now()`.
- `observacao`: `Text`, opcional, máximo 2000 caracteres (`observacao IS NULL OR length(btrim(observacao)) <= 2000`); na desativação, registra o motivo.
- Constraint: `ck_veiculo_historico_desativacao_motivo`: `acao <> 'desativado' OR (observacao IS NOT NULL AND length(btrim(observacao)) BETWEEN 3 AND 500)`.
- Índice: `ix_veiculo_historico_veiculo_id`.
- Append-only.

#### `compatibilidades`

- `id`: `BigInteger`, PK.
- `produto_id`: FK para `produtos.id` (`RESTRICT`).
- `veiculo_id`: FK para `veiculos.id` (`RESTRICT`).
- `fonte`: `Text`, obrigatória; `btrim` entre 3 e 500 caracteres.
- `confirmado_por_usuario_id`: FK para `usuarios.id` (`RESTRICT`), obrigatório.
- `confirmado_em`: `DateTime(timezone=True)`, `server_default now()`, obrigatório.
- `observacao`: `Text`, opcional, máximo 2000 caracteres.
- `ativo`: `Boolean NOT NULL DEFAULT true`.
- `desativado_por_usuario_id`, `desativado_em`, `motivo_desativacao`: conforme §4.2 (na desativação em cascata por desativação de produto/veículo, registra o `usuario_id` autenticado que solicitou a operação).
- `criado_em`: `DateTime(timezone=True)`, `server_default now()`.
- Constraints:
  - `ck_compatibilidades_fonte`: `length(btrim(fonte)) BETWEEN 3 AND 500`.
  - `ck_compatibilidades_desativacao` conforme §4.2.
  - `uq_compatibilidades_ativas`: índice único parcial em `(produto_id, veiculo_id) WHERE ativo = true`.
- Índices: `ix_compatibilidades_produto_id`, `ix_compatibilidades_veiculo_id`.
- Não existe coluna `confirmado` booleana: a própria linha só nasce após confirmação explícita.

#### `compatibilidade_historico`

- `id`: `BigInteger`, PK.
- `compatibilidade_id`: FK para `compatibilidades.id` (`RESTRICT`).
- `acao`: `String(30)`, domínio `confirmada|desativada` (`ck_compatibilidade_historico_acao`).
- `usuario_id`: FK para `usuarios.id` (`RESTRICT`).
- `criado_em`: `DateTime(timezone=True)`, `server_default now()`.
- `observacao`: `Text`, opcional, máximo 2000 caracteres; na desativação, registra o motivo.
- Constraint: `ck_compatibilidade_historico_desativacao_motivo`: `acao <> 'desativada' OR (observacao IS NOT NULL AND length(btrim(observacao)) BETWEEN 3 AND 500)`.
- Índice: `ix_compatibilidade_historico_compatibilidade_id`.
- Append-only.
- Reativação **não** altera a linha antiga: cria uma nova linha ativa, com nova fonte, novo `confirmado_por_usuario_id`, novo `confirmado_em` e evento `confirmada` no histórico da nova linha. A linha antiga permanece inativa e imutável. Não existe evento `reativada` em compatibilidade, porque a confirmação é sempre um novo ato.

#### `orcamentos`

- `id`: `BigInteger`, PK.
- `cliente_nome`: `String(150)`, obrigatório, `btrim` entre 2 e 150 caracteres (`ck_orcamentos_cliente_nome`).
- `observacoes`: `Text`, opcional, máximo 2000 caracteres.
- `status`: `String(20)`, obrigatório, domínio `rascunho|enviado|aprovado|cancelado`, `server_default 'rascunho'` (`ck_orcamentos_status`).
- `versao`: `Integer NOT NULL DEFAULT 1`, `>= 1` (`ck_orcamentos_versao`).
- `usuario_id`: FK para `usuarios.id` (`RESTRICT`).
- `criado_em`, `atualizado_em`: `DateTime(timezone=True)`, `server_default now()`.
- Índices: `ix_orcamentos_status`, `ix_orcamentos_criado_em`, `ix_orcamentos_usuario_id`.

#### `orcamento_itens`

- `id`: `BigInteger`, PK.
- `orcamento_id`: FK para `orcamentos.id` (`ON DELETE RESTRICT`), coerente com a regra de nunca apagar orçamento fisicamente.
- `produto_id`: FK para `produtos.id` (`RESTRICT`); identificação do produto original.
- `produto_nome`: `String(150)`, obrigatório; snapshot de `produtos.nome` (`String(150)` na `0001`) no momento da elaboração.
- `produto_sku`: `String(40)`, obrigatório; snapshot do SKU no momento da elaboração.
- `descricao`: `Text`, opcional, máximo 2000 caracteres; descrição do item. Usa o texto informado pelo usuário; quando omitida, o servidor copia `produto.descricao` do momento da elaboração.
- `quantidade`: `Integer`, obrigatório, `> 0` e `<= 1000000`.
- `preco_unitario`: `Numeric(12,2)`, obrigatório, `>= 0` e `<= 9999999.99`; snapshot do valor informado.
- `subtotal`: `Numeric(18,2)`, obrigatório, `>= 0`; calculado com `Decimal` e persistido no momento da gravação.
- Constraints:
  - `ck_orcamento_itens_quantidade`: `quantidade > 0 AND quantidade <= 1000000`.
  - `ck_orcamento_itens_preco`: `preco_unitario >= 0 AND preco_unitario <= 9999999.99`.
  - `ck_orcamento_itens_subtotal`: `subtotal >= 0 AND subtotal = quantidade * preco_unitario`.
  - Não há constraint de unicidade de `produto_id` por orçamento. Duas linhas do mesmo produto são permitidas nesta proposta; consolidar linhas é decisão comercial, não regra técnica inventada.
- Índice: `ix_orcamento_itens_orcamento_id`.
- O total do orçamento é a soma dos subtotais persistidos, calculada em `Decimal` na resposta; não é coluna derivada de `orcamentos`, mas é registrado no snapshot de versão.
- Alterações posteriores no cadastro do produto não alteram `produto_nome`, `produto_sku`, `descricao`, `preco_unitario`, `quantidade` nem `subtotal` do item histórico.

#### `orcamento_historico`

- `id`: `BigInteger`, PK.
- `orcamento_id`: FK para `orcamentos.id` (`RESTRICT`).
- `acao`: `String(30)`, domínio `criado|atualizado|status_alterado|versao_gerada|cancelado` (`ck_orcamento_historico_acao`).
- `versao`: `Integer`, obrigatório, `>= 1` (`ck_orcamento_historico_versao`).
- `usuario_id`: FK para `usuarios.id` (`RESTRICT`).
- `criado_em`: `DateTime(timezone=True)`, `server_default now()`.
- `observacao`: `Text`, opcional, máximo 2000 caracteres; no cancelamento, registra o motivo (`ck_orcamento_historico_cancelamento_motivo`: `acao <> 'cancelado' OR (observacao IS NOT NULL AND length(btrim(observacao)) BETWEEN 3 AND 500)`).
- Índice: `ix_orcamento_historico_orcamento_id`.
- Append-only.

#### `orcamento_versoes`

- `id`: `BigInteger`, PK.
- `orcamento_id`: FK para `orcamentos.id` (`RESTRICT`).
- `versao`: `Integer`, obrigatório, `>= 1` (`ck_orcamento_versoes_versao`).
- `status`: `String(20)`, obrigatório; situação no momento do snapshot; `ck_orcamento_versoes_status` usa o mesmo domínio de `orcamentos.status`.
- `usuario_id`: FK para `usuarios.id` (`RESTRICT`).
- `criado_em`: `DateTime(timezone=True)`, `server_default now()`.
- `motivo`: `Text`, obrigatório; `btrim` entre 3 e 500 caracteres (`ck_orcamento_versoes_motivo`).
- `conteudo`: `JSONB`, obrigatório; snapshot autocontido do cabeçalho e dos itens, incluindo `produto_nome`, `produto_sku`, `quantidade`, `preco_unitario`, `subtotal`, `descricao` e total. O objeto deve conter a chave `total` como string decimal canônica, para não perder precisão.
- Constraint: `uq_orcamento_versoes_numero`: UNIQUE em `(orcamento_id, versao)`.
- Índice: `ix_orcamento_versoes_orcamento_id`.
- Append-only; nunca sofre `UPDATE` nem `DELETE`.

#### `produto_historico`

- `id`: `BigInteger`, PK.
- `produto_id`: FK para `produtos.id` (`RESTRICT`).
- `acao`: `String(30)`, domínio `criado|atualizado|desativado|reativado` (`ck_produto_historico_acao`).
- `usuario_id`: FK para `usuarios.id` (`RESTRICT`).
- `criado_em`: `DateTime(timezone=True)`, `server_default now()`.
- `observacao`: `Text`, opcional, máximo 2000 caracteres; na desativação, registra o motivo.
- Constraint: `ck_produto_historico_desativacao_motivo`: `acao <> 'desativado' OR (observacao IS NOT NULL AND length(btrim(observacao)) BETWEEN 3 AND 500)`.
- Índice: `ix_produto_historico_produto_id`.
- Append-only.

#### `referencia_historico`

- `id`: `BigInteger`, PK.
- `entidade`: `String(20)`, domínio `categorias|marcas|fabricantes|fornecedores` (`ck_referencia_historico_entidade`).
- `registro_id`: `BigInteger`, obrigatório.
- `acao`: `String(30)`, domínio `criado|atualizado|desativado|reativado` (`ck_referencia_historico_acao`).
- `usuario_id`: FK para `usuarios.id` (`RESTRICT`).
- `criado_em`: `DateTime(timezone=True)`, `server_default now()`.
- `observacao`: `Text`, opcional, máximo 2000 caracteres; na desativação, registra o motivo.
- Constraint: `ck_referencia_historico_desativacao_motivo`: `acao <> 'desativado' OR (observacao IS NOT NULL AND length(btrim(observacao)) BETWEEN 3 AND 500)`.
- Índice: `ix_referencia_historico_registro` em `(entidade, registro_id)`.
- Append-only.
- Tabela polimórfica sem FK para o registro. A integridade é garantida pelo serviço, e os registros referenciados nunca são apagados fisicamente.

### 4.4 Resumo de índices únicos e constraints críticas

| Nome | Tabela | Tipo | Definição |
|---|---|---|---|
| `uq_fornecedores_nome` | `fornecedores` | UNIQUE | `(nome)` |
| `uq_movimentacoes_chave_operacao` | `movimentacoes_estoque` | UNIQUE | `(chave_operacao)` global |
| `uq_movimentacoes_id_produto` | `movimentacoes_estoque` | UNIQUE | `(id, produto_id)` para FK composta de origem |
| `fk_movimentacoes_origem_mesmo_produto` | `movimentacoes_estoque` | FK composta | `(movimentacao_origem_id, produto_id) -> (id, produto_id)` |
| `ck_movimentacoes_origem_diferente` | `movimentacoes_estoque` | CHECK | `movimentacao_origem_id IS NULL OR movimentacao_origem_id <> id` |
| `ux_veiculos_chave` | `veiculos` | Índice único de expressão | `(lower(btrim(marca)), lower(btrim(modelo)), COALESCE(lower(btrim(versao)), ''), ano_inicio, ano_fim)` |
| `ck_veiculos_versao` | `veiculos` | CHECK | `versao IS NULL OR length(btrim(versao)) BETWEEN 1 AND 120` |
| `uq_compatibilidades_ativas` | `compatibilidades` | Índice único parcial | `(produto_id, veiculo_id) WHERE ativo = true` |
| `uq_orcamento_versoes_numero` | `orcamento_versoes` | UNIQUE | `(orcamento_id, versao)` |
| `ck_estoques_saldo_nao_negativo` | `estoques` | CHECK | `saldo >= 0` |
| `ck_movimentacoes_coerencia` | `movimentacoes_estoque` | CHECK | Aritmética do saldo por tipo |
| `ck_movimentacoes_hash` | `movimentacoes_estoque` | CHECK | `dados_hash ~ '^[0-9a-f]{64}$'` |
| `ck_orcamento_itens_subtotal` | `orcamento_itens` | CHECK | `subtotal = quantidade * preco_unitario` |
| `ck_orcamento_itens_quantidade` | `orcamento_itens` | CHECK | `quantidade BETWEEN 1 AND 1000000` |
| `ck_orcamento_itens_preco` | `orcamento_itens` | CHECK | `preco_unitario BETWEEN 0 AND 9999999.99` |
| `ck_<tabela>_desativacao` | `produtos`, referências, `veiculos`, `compatibilidades` | CHECK | Consistência entre `ativo`, usuário, data e `motivo_desativacao` (3–500 chars) |

Não há constraint de unicidade `(orcamento_id, produto_id)`; a tabela acima reflete essa decisão. A ausência de unicidade não afeta a integridade referencial nem o cálculo do total.

### 4.5 Classificação da migration e estratégia de recuperação

A migration `0003` **não é “reversível” sem qualificação**. É necessário distinguir quatro conceitos:

| Conceito | O que significa | Quando usar |
|---|---|---|
| Reversão estrutural | `downgrade()` remove tabelas e colunas criadas, devolvendo o schema à `0002` | Somente em banco isolado, descartável e sem dados relevantes |
| Rollback destrutivo | `downgrade()` com dados apaga movimentações, orçamentos, compatibilidades e históricos | Nunca em produção; apenas em teste descartável, com backup |
| Recuperação por backup | Restaurar backup íntegro do banco | Falha em produção ou perda de dados |
| Correção por nova migration | Criar `0004` para corrigir schema ou dados | Procedimento normal em produção |

Regras:

- `downgrade()` da `0003` é **estruturalmente possível**, mas **destrutivo quando há dados**. Não deve ser apresentado como procedimento normal de recuperação.
- Em produção, a recuperação preferencial é backup/restore ou nova migration corretiva. `downgrade` não é procedimento operacional padrão.
- Testes de `upgrade` e `downgrade` só podem ocorrer em banco isolado e descartável, após validar URL, usuário, banco corrente e nome exato do banco de teste.
- O `downgrade()` deve remover, nesta ordem:
  1. triggers de imutabilidade (`UPDATE`/`DELETE`/`TRUNCATE`) de todas as tabelas históricas;
  2. função `fn_bloquear_alteracao_historico()`;
  3. índices únicos, parciais e funcionais criados pela `0003` (inclusive `ix_produtos_ativo`);
  4. vínculos `papel_permissao` das novas permissões;
  5. novas permissões de `permissoes`;
  6. tabelas novas na ordem inversa às dependências (`referencia_historico`, `produto_historico`, `orcamento_versoes`, `orcamento_historico`, `orcamento_itens`, `orcamentos`, `compatibilidade_historico`, `compatibilidades`, `veiculo_historico`, `veiculos`, `movimentacoes_estoque`, `estoques`, `fornecedores`);
  7. constraints `ck_<tabela>_desativacao`, FKs `fk_<tabela>_desativado_por_usuario_id` e colunas aditivas de `produtos`, `categorias`, `marcas` e `fabricantes`.
- As tabelas novas devem ser removidas antes das colunas das tabelas existentes; as FKs de `movimentacoes_estoque`, `compatibilidades`, `orcamento_itens` e históricos precisam deixar de existir antes de `produtos` e `usuarios` perderem as colunas referenciadas.
- O `downgrade` não deve remover dados de `0001`/`0002`; ele apenas desfaz o que a `0003` criou.
- Se a migration falhar no meio, o Alembic deve reverter a transação. Se o schema ficar inconsistente no banco isolado, restaurar `public` com `DROP SCHEMA public CASCADE; CREATE SCHEMA public; ALTER SCHEMA public OWNER TO macchina_teste;` e reaplicar `alembic upgrade head`. Esse procedimento é exclusivo do banco de teste.
- O `downgrade` não deve ser testado no banco da aplicação.

### 4.6 Imutabilidade do histórico na camada de banco

A imutabilidade não pode depender apenas do serviço. Proposta:

1. **Trigger de proteção** em `movimentacoes_estoque`, `compatibilidade_historico`, `orcamento_historico`, `orcamento_versoes`, `produto_historico`, `veiculo_historico` e `referencia_historico`:
   ```sql
   CREATE OR REPLACE FUNCTION fn_bloquear_alteracao_historico()
   RETURNS trigger LANGUAGE plpgsql AS $$
   BEGIN
     RAISE EXCEPTION 'Tabela % é append-only; % não permitido', TG_TABLE_NAME, TG_OP;
   END;
   $$;

   CREATE TRIGGER tg_movimentacoes_somente_insert
   BEFORE UPDATE OR DELETE ON movimentacoes_estoque
   FOR EACH ROW EXECUTE FUNCTION fn_bloquear_alteracao_historico();

   CREATE TRIGGER tg_movimentacoes_sem_truncate
   BEFORE TRUNCATE ON movimentacoes_estoque
   FOR EACH STATEMENT EXECUTE FUNCTION fn_bloquear_alteracao_historico();
   ```
   Repetir os dois triggers para cada tabela histórica. O trigger de `TRUNCATE` é obrigatório porque `BEFORE UPDATE OR DELETE` não intercepta `TRUNCATE`.
2. **Permissões de banco:** a role da aplicação recebe apenas `SELECT` e `INSERT` nas tabelas históricas; `UPDATE`, `DELETE` e `TRUNCATE` não são concedidos. A role de migrations/administração é separada.
3. **Limitação:** se a aplicação usar a mesma role proprietária das tabelas, `GRANT` não protege, porque o proprietário contorna permissões. Nesse caso, os triggers são obrigatórios. A separação de roles é recomendada, mas depende de decisão operacional e não será executada nesta etapa.
4. **Teste:** a suíte SQL deve tentar `UPDATE`, `DELETE` e `TRUNCATE` em cada tabela histórica e exigir falha do banco.

`estoques` é a única tabela mutável do domínio de estoque, pois é cache do saldo. A fonte auditável permanece `movimentacoes_estoque`.

---

## 5. Domínios funcionais

### 5.1 Cadastros de referência

**Entidades:** `categorias`, `marcas`, `fabricantes` e `fornecedores`.

**Rotas propostas**

- `GET /api/{entidade}` — lista com `limit`, `offset`, `nome`, `incluir_inativos=false`.
- `POST /api/{entidade}` — cria com HTTP 201.
- `GET /api/{entidade}/{id}` — consulta.
- `PUT /api/{entidade}/{id}` — renomeia; `POST /api/{entidade}/{id}/reativar` reativa explicitamente.
- `DELETE /api/{entidade}/{id}` — desativação lógica, com motivo obrigatório em corpo JSON (`{"motivo": "..."}`), retornando 204 (em clientes/testes `httpx`, enviar via `client.request("DELETE", ..., json=...)`).
- `GET /api/{entidade}/{id}/historico` — histórico da entidade (`referencia:ler`).

`{entidade}` assume apenas `categorias`, `marcas`, `fabricantes` ou `fornecedores` (`Literal` no path).

**Validações**

- `nome`: obrigatório, 2 a 120 caracteres, `trim`, `extra="forbid"`.
- Duplicidade exata de nome retorna 409. A unicidade do banco é case-sensitive; comparação case-insensitive não é prometida nesta fase.
- Referência a registro inativo em produto ou outras rotas retorna 422.
- Reativação por rota explícita deve respeitar a unicidade existente e limpar os campos de desativação; reativar registro já ativo retorna 409 sem nova escrita.
- Desativação exige `motivo` com 3 a 500 caracteres após `btrim`; o servidor registra usuário autenticado e data/hora. Desativar registro já inativo retorna 409 sem sobrescrever a auditoria anterior.
- Desativação de categoria, marca ou fabricante com produto ativo vinculado é **bloqueada** com 409. O operador deve antes desvincular ou desativar os produtos; nenhum vínculo é apagado automaticamente.
- `fornecedores` não possui vínculo com produtos nesta fase, portanto a regra anterior não se aplica a ele.
- Toda criação, atualização, desativação e reativação gera evento em `referencia_historico`.
- O motivo nunca é enviado por query string, para não aparecer em log de acesso.

**Critérios de conclusão**

- CRUD protegido por `referencia:ler` / `referencia:gerenciar`.
- Nenhuma exclusão física enquanto houver histórico.
- Testes de 201, 200, 204, 404, 409 (inclusive dupla desativação/reativação), 422, paginação, desativação com motivo e histórico.

### 5.2 Produtos

**Operações acrescentadas**

- `PUT /api/produtos/{produto_id}` — atualização controlada, sem permitir `ativo`/campos de desativação no schema.
- `POST /api/produtos/{produto_id}/reativar` — reativação explícita, com evento `reativado`.
- `DELETE /api/produtos/{produto_id}` — desativação lógica, com motivo obrigatório em corpo JSON (`{"motivo": "..."}`, 3 a 500 caracteres) e resposta 204.
- `GET /api/produtos/{produto_id}/historico` — histórico do produto (`produto:ler`).

**Regras preservadas**

- SKU obrigatório, único, normalizado em maiúsculas.
- Código de barras opcional.
- Marca e fabricante separados.
- Erros 422/404/409 no formato `detail` com `type`, `loc` e `msg`, sem expor `input` e sem interpolar valores recebidos nas mensagens de `ValueError`.
- Resposta de criação (`CadastroValidadoResponse` / `ProdutoValidado`) continua sem ID nem `ativo` do registro criado; consultas (`ProdutoResposta`) continuam omitindo `criado_em` e `atualizado_em` para preservar a compatibilidade com `test_resposta_de_consulta_nao_expoe_timestamps`. O filtro `incluir_inativos=true` pode retornar campo `ativo` apenas em schema/campo explícito sem quebrar a omissão de timestamps (ou em rota dedicada, validada junto aos testes existentes).

**Regras acrescentadas**

- `PUT` permite alterar nome, SKU, código de barras, descrição e IDs de referência; não permite alterar `id`, `ativo`, `desativado_por_usuario_id`, `desativado_em` nem `motivo_desativacao` (`extra="forbid"`).
- Novo SKU duplicado retorna 409.
- Referência inativa ou inexistente retorna 422.
- Produto inativo não pode receber nova movimentação nem ser usado em novo orçamento; itens históricos permanecem legíveis.
- `DELETE` redefine `ativo=false`, grava `desativado_por_usuario_id`, `desativado_em` e `motivo_desativacao`, e gera evento em `produto_historico`. Se o produto já estiver inativo, retorna 409 sem sobrescrever a desativação anterior.
- `POST /reativar` exige `produto:atualizar`, limpa os campos de desativação e gera evento `reativado`; se o produto já estiver ativo, retorna 409 sem nova escrita. Não reativa compatibilidades automaticamente.
- Código de barras repetido não é bloqueado pelo banco; a consulta exata mantém o comportamento atual de retornar o menor ID. O design não transforma esse campo em identificador único nesta fase.
- Desativação de produto com `estoques.saldo > 0` é **bloqueada** com 409. O procedimento controlado é:
  1. conferir o saldo físico;
  2. registrar movimentação de `ajuste` para zero, com motivo e `chave_operacao`;
  3. somente então desativar o produto.
  Não existe transferência automática de saldo nesta fase.
- Desativação de produto com compatibilidades ativas desativa essas compatibilidades na mesma transação, com motivo `produto desativado` e evento em `compatibilidade_historico` registrando o usuário autenticado solicitante.
- Listagem e consultas por ID/SKU/código de barras omitem inativos por padrão; `incluir_inativos=true` é explícito e exige `produto:ler`.

**Preços**

Não existe campo de preço em `Produto`. O preço do orçamento é informado no item e snapshotado nele, conforme decisão 1 registrada na §12.3.

### 5.3 Estoque

**Princípio:** o saldo é resultado de movimentações auditáveis; a linha `estoques` é cache transacional do último saldo.

**Operações propostas**

- `GET /api/estoque/produto/{produto_id}` — saldo atual; produto inativo continua consultável para leitura e histórico.
- `POST /api/estoque/movimentacoes` — registra entrada, saída, ajuste ou inventário inicial; retorna 201 (ou 200/201 com `Idempotent-Replay: true` em replay idempotente, conforme contrato definido na implementação).
- `GET /api/estoque/movimentacoes` — histórico com filtros por produto, tipo, período, usuário e paginação.
- `GET /api/estoque/resumo` — totais para a visão geral: produtos ativos, produtos com saldo, saldo total e movimentações recentes, sem carregar listas completas.
- `GET /api/estoque/produto/{produto_id}/conferencia` — confronta saldo atual com saldo reconstruído; exige `estoque:conferir`.

**Regras obrigatórias**

- Toda nova movimentação exige produto ativo, tipo, quantidade, motivo, data/hora, usuário autenticado e `chave_operacao`.
- O produto é bloqueado com `FOR UPDATE` antes de qualquer leitura ou escrita de saldo; a ordem é sempre produto → estoque.
- `entrada`: soma.
- `saida`: subtrai e rejeita saldo insuficiente com 409.
- `ajuste`: define o saldo final, permitindo zero; nunca permite negativo.
- `inventario`: define o saldo inicial conferido, permitindo zero; só é aceito como primeira movimentação do produto (`NOT EXISTS` em `movimentacoes_estoque`).
- Correção é sempre uma nova movimentação, vinculada por `movimentacao_origem_id` quando aplicável; a origem deve pertencer ao mesmo produto e não pode ser a própria linha (garantido no serviço e pela FK composta `fk_movimentacoes_origem_mesmo_produto`).
- Transação atômica, com bloqueio da linha do produto.
- Constraint de banco é a última barreira contra saldo negativo e contra aritmética incoerente.

#### 5.3.1 Criação concorrente da primeira linha de estoque

O bloqueio `SELECT ... FOR UPDATE` sobre uma linha inexistente **não protege** a criação concorrente dessa linha. A estratégia proposta é:

1. `BEGIN`.
2. `SELECT id, ativo FROM produtos WHERE id = :produto_id FOR UPDATE` — a linha do produto sempre existe (se não existir, `ROLLBACK` e retorna 404); o lock funciona como mutex por produto.
3. Consultar `movimentacoes_estoque` pela `chave_operacao` global. Se já existir:
   - mesmo `produto_id` e mesmo `dados_hash`: executar `ROLLBACK` (nenhuma escrita) e devolver o resultado original com `Idempotent-Replay: true`;
   - `produto_id` ou `dados_hash` diferente: executar `ROLLBACK` e retornar 409 `chave_operacao_reutilizada`, sem alterar saldo.
4. Verificar `produtos.ativo = true` para nova movimentação; se inativo, executar `ROLLBACK` e retornar 422.
5. `INSERT INTO estoques (produto_id, saldo) VALUES (:produto_id, 0) ON CONFLICT (produto_id) DO NOTHING`.
6. `SELECT saldo FROM estoques WHERE produto_id = :produto_id FOR UPDATE` — agora a linha existe e está bloqueada.
7. Calcular `saldo_posterior` conforme o tipo; a primeira movimentação exige `saldo_anterior = 0`; para `inventario`, rejeitar com 409 (e `ROLLBACK` integral) se já existir movimentação para o produto; para `saida` sem saldo, `ROLLBACK` integral e 409.
8. Inserir a movimentação com `chave_operacao` e `dados_hash` dentro de `SAVEPOINT`, para tratar violação de unicidade sem abortar a transação antes da leitura de replay:
   - se ocorrer violação de `uq_movimentacoes_chave_operacao`: executar `ROLLBACK TO SAVEPOINT`, reler a movimentação pela chave, executar `ROLLBACK` da transação externa (desfazendo inclusive eventual linha criada no passo 5 para outro produto) e devolver replay (se mesmo produto e hash) ou 409 (caso contrário).
9. Atualizar `estoques.saldo` e `atualizado_em`.
10. `COMMIT`.

Regras adicionais:

- A ordem de locks é sempre **produto → estoque**, para evitar deadlock entre operações concorrentes.
- Duas primeiras movimentações simultâneas no mesmo produto são serializadas pelo lock do produto; a segunda enxerga o saldo já atualizado pela primeira.
- Duas requisições com a mesma chave e produtos diferentes são serializadas pela constraint global de `chave_operacao`; a perdedora trata a violação em `SAVEPOINT`, relê, executa `ROLLBACK` da transação externa (evitando linha órfã em `estoques`) e devolve 409.
- Falha ou conflito em qualquer etapa executa `ROLLBACK` integral; não pode restar movimentação sem atualização de saldo nem linha em `estoques` sem movimentação.
- O `INSERT ... ON CONFLICT DO NOTHING` evita corrida de criação; o `SELECT ... FOR UPDATE` seguinte garante leitura consistente.
- A constraint `ck_movimentacoes_coerencia` e a `ck_estoques_saldo_nao_negativo` funcionam como defesa final.

#### 5.3.2 Idempotência obrigatória

- `chave_operacao` é obrigatória, com 8 a 80 caracteres, `trim`, e formato recomendado UUID v4 ou ULID.
- `dados_hash` é SHA-256 de uma serialização canônica de: `produto_id`, `tipo`, `quantidade`, `motivo` normalizado, `movimentacao_origem_id` e `usuario_id`. O `usuario_id` entra no hash para impedir replay por outro usuário.
- A normalização canônica do motivo é: `btrim`, colapso de espaços internos para um espaço, codificação UTF-8 e nenhuma conversão de caixa. A serialização é JSON com chaves ordenadas, sem espaços e com inteiros em decimal; o hash é hexadecimal minúsculo de 64 caracteres.
- Comportamento:
  - **Mesma chave e mesmos dados:** devolver o resultado original, sem criar nova movimentação. Resposta idempotente, com os mesmos `id`, `saldo_anterior`, `saldo_posterior` e `criado_em`.
  - **Mesma chave e dados diferentes:** rejeitar com 409 `chave_operacao_reutilizada`, sem alterar saldo nem histórico.
  - **Requisições simultâneas com a mesma chave:** a constraint `uq_movimentacoes_chave_operacao` é global e permite que apenas uma transação insira. A outra bloqueia até o commit da primeira; ao receber violação de unicidade, faz `ROLLBACK TO SAVEPOINT`, relê a movimentação pela chave, executa `ROLLBACK` da transação externa e compara produto e `dados_hash`.
- O tratamento de violação deve ocorrer dentro de `SAVEPOINT` para permitir a releitura antes do `ROLLBACK` externo.
- A resposta de replay deve indicar claramente que não houve nova movimentação, por exemplo com header `Idempotent-Replay: true`.
- A chave é global; reutilizá-la em outro produto é conflito, não operação independente. Isso evita replay cruzado e mantém a semântica de “uma chave = uma operação”.

#### 5.3.3 Conferência e reconstrução do saldo

A conferência é somente leitura e não corrige dados automaticamente.

Reconstrução pela soma dos deltas:

```sql
SELECT
  m.produto_id,
  COALESCE(SUM(
    CASE
      WHEN m.tipo = 'entrada' THEN m.quantidade
      WHEN m.tipo = 'saida' THEN -m.quantidade
      WHEN m.tipo IN ('ajuste','inventario') THEN m.saldo_posterior - m.saldo_anterior
    END
  ), 0) AS saldo_reconstruido
FROM movimentacoes_estoque m
WHERE m.produto_id = :produto_id
GROUP BY m.produto_id;
```

Conferência da cadeia:

```sql
SELECT m.id, m.saldo_anterior, m.saldo_posterior,
       LAG(m.saldo_posterior) OVER (ORDER BY m.id) AS saldo_posterior_anterior
FROM movimentacoes_estoque m
WHERE m.produto_id = :produto_id
ORDER BY m.id;
```

- A cadeia é consistente quando o primeiro `saldo_anterior` é `0` e cada `saldo_anterior` é igual ao `saldo_posterior` da movimentação anterior.
- Divergência entre `estoques.saldo`, soma dos deltas ou cadeia deve ser reportada, nunca corrigida por `UPDATE`.
- Correção é uma nova movimentação de `ajuste`, com motivo, `chave_operacao` e usuário, preservando o histórico.
- A conferência em massa pode ser feita por comando administrativo futuro (`python -m app.cli conferir-estoque`), sem escrita automática.
- A permissão `estoque:conferir` é restrita a `administrador`.

#### 5.3.4 Inventário inicial

Procedimento proposto:

1. O operador conta fisicamente o produto.
2. Se o produto nunca teve movimentação, registra uma movimentação `inventario` com `quantidade` igual ao saldo conferido (`>= 0`).
3. `motivo` é obrigatório e deve identificar a conferência, por exemplo `inventário inicial — conferência física`.
4. `chave_operacao` é obrigatória e única.
5. O servidor registra usuário, data/hora, `saldo_anterior = 0` e `saldo_posterior = quantidade`.
6. Se a contagem for zero, a movimentação é registrada com `quantidade = 0`, para que exista trilha de auditoria.
7. Se o produto já tiver qualquer movimentação, `inventario` é rejeitado com 409; contagens posteriores usam `ajuste`.

**Critérios de conclusão**

- Testes de entrada, saída, ajuste para zero, inventário inicial, saldo insuficiente, chave duplicada, mesma chave com dados diferentes, concorrência na primeira movimentação, concorrência com a mesma chave (inclusive sem criar linha órfã em `estoques`), conferência de saldo e imutabilidade do histórico.

### 5.4 Veículos e compatibilidade

**Regra crítica:** nenhuma compatibilidade pode ser presumida, inferida, importada ou exibida como confirmada sem fonte e confirmação explícita de usuário autenticado.

**Rotas propostas**

- `GET/POST /api/veiculos`
- `GET/PUT/DELETE /api/veiculos/{id}`
- `POST /api/veiculos/{id}/reativar`
- `GET /api/veiculos/{id}/historico`
- `GET /api/compatibilidade/produtos/{produto_id}`
- `POST /api/compatibilidade/produtos/{produto_id}/veiculos/{veiculo_id}`
- `POST /api/compatibilidade/{id}/desativar`
- `GET /api/compatibilidade/{id}/historico`

**Corpo obrigatório da confirmação**

```json
{
  "confirmado": true,
  "fonte": "catálogo do fabricante — documento fornecido pelo operador",
  "observacao": "texto opcional"
}
```

`confirmado` deve ser `Literal[True]`. Qualquer outro valor é rejeitado com 422. O servidor registra `confirmado_por_usuario_id` e `confirmado_em`; o cliente não pode enviar esses campos (`extra="forbid"`).

**Regras acrescentadas**

- `DELETE /api/veiculos/{id}` é lógico, exige motivo em corpo JSON (`{"motivo": "..."}`, 3 a 500 caracteres), grava usuário, data/hora e evento em `veiculo_historico`, e retorna 204. Se já estiver inativo, retorna 409 sem nova escrita.
- `POST /api/veiculos/{id}/reativar` exige `veiculo:gerenciar`, limpa os campos de desativação e gera evento `reativado`. Se já estiver ativo, retorna 409 sem nova escrita.
- Vínculo ativo duplicado retorna 409.
- Desativação de compatibilidade exige motivo em corpo JSON (`3` a `500` caracteres) e registra usuário, data e evento em `compatibilidade_historico`; se já estiver inativa, retorna 409 sem nova escrita.
- Reativação de compatibilidade não altera a linha antiga: cria novo vínculo ativo com nova confirmação, fonte, usuário e data; a linha anterior permanece inativa.
- Nenhum seed de veículos ou compatibilidades.
- Atributos de identificação atuais: `marca`, `modelo`, `versao` opcional (vazio/espaços normalizado para `None`), `ano_inicio` e `ano_fim`. Motorização, geração, código FIPE e outros atributos **não** são adicionados; os atributos atuais foram mantidos conforme decisão 10 registrada na §12.3.
- A unicidade lógica usa índice único de expressão com `btrim` e `lower`, conforme §4.3.
- Cadastro, atualização, desativação e reativação de veículo geram evento em `veiculo_historico`.

**Comportamento na desativação**

- Desativar um veículo desativa, na mesma transação, todas as compatibilidades ativas que o referenciam, com motivo `veículo desativado` e evento em `compatibilidade_historico` registrando o usuário autenticado solicitante; a própria desativação do veículo gera evento em `veiculo_historico`.
- Desativar um produto desativa, na mesma transação, todas as compatibilidades ativas que o referenciam, com motivo `produto desativado` e evento em `compatibilidade_historico` registrando o usuário autenticado solicitante.
- Consultas de compatibilidade só retornam registros em que `compatibilidades.ativo = true`, `produtos.ativo = true` e `veiculos.ativo = true`.
- Registros inativos permanecem no histórico, mas **não** aparecem como compatibilidade válida.
- Se o produto consultado não existir, retornar 404; se existir e estiver inativo, retornar 200 com lista vazia, sem expor vínculos inativos como válidos.
- Reativar produto ou veículo **não** reativa compatibilidades automaticamente; cada vínculo exige nova confirmação explícita.

### 5.5 Orçamentos

**Rotas propostas**

- `GET/POST /api/orcamentos`
- `GET/PUT/DELETE /api/orcamentos/{id}`
- `PATCH /api/orcamentos/{id}/status`
- `GET /api/orcamentos/{id}/historico`
- `GET /api/orcamentos/{id}/versoes`
- `GET /api/orcamentos/{id}/versoes/{versao}`

**Regras**

- `POST` aceita `cliente_nome`, `observacoes`, `status` opcional e `itens` (obrigatório, com `1 <= len(itens) <= 200`). O único status aceito na criação é `rascunho`; qualquer outro retorna 422. Aprovação e envio ocorrem por `PATCH /status`, nunca na criação.
- Cada item de entrada contém apenas `produto_id`, `quantidade`, `preco_unitario` e `descricao` opcional (`extra="forbid"`).
- No momento da gravação, o servidor consulta o produto ativo (`ativo = true`; se inexistente ou inativo, retorna 422), copia `produto_nome` e `produto_sku` a partir do cadastro atual do produto, usa `quantidade` e `preco_unitario` informados e calcula `subtotal = Decimal(quantidade) * Decimal(preco_unitario)` no servidor. Se `descricao` não for informada, copia `produto.descricao`; se for informada, usa o texto do usuário. O cliente **não** pode enviar `produto_nome`, `produto_sku` nem `subtotal` (rejeitados com `extra="forbid"`).
- `produto_nome`, `produto_sku`, `descricao`, `quantidade`, `preco_unitario` e `subtotal` preservam o estado do momento da elaboração.
- `subtotal` é calculado com `Decimal`, persistido e conferido por constraint; o total do orçamento é a soma dos subtotais, na mesma precisão.
- Quantidade aceita de 1 a 1.000.000; preço unitário aceita de 0 a 9.999.999,99 (máximo 2 casas decimais). Valores fora da faixa retornam 422 antes do cálculo, evitando transbordo.
- `PUT` recebe o mesmo payload com `motivo_revisao` opcional (obrigatório com 3 a 500 caracteres quando `status == 'enviado'`, retornando 422 se omitido), substitui cabeçalho e itens em uma transação, exige `produto.ativo = true` para os itens enviados e só atua nos estados permitidos pela política provisória.
- `PATCH /status` altera a situação e grava histórico. A decisão nº 5 foi tomada em 2026-12-02 (Opção A): `rascunho → enviado`, `enviado → aprovado`, `enviado → rascunho` com justificativa e `rascunho/enviado → cancelado` com motivo. `aprovado` e `cancelado` são imutáveis; `cancelado` só é atingido por `DELETE`, com motivo. O schema aceita `rascunho`, `enviado` e `aprovado` no PATCH; transição inválida retorna 409 e devolução sem motivo retorna 422 em `body.motivo`.
- `DELETE` é lógico via status `cancelado`, exige motivo em corpo JSON (`{"motivo": "..."}`, 3 a 500 caracteres), grava `orcamento_historico` (`acao = 'cancelado'`) com o motivo em `observacao`, e não remove itens nem toca estoque. Só atua em `rascunho` e `enviado`; se estiver `cancelado` ou `aprovado`, retorna 409 em `path.orcamento_id` sem nova escrita.
- **Nenhuma rota de orçamento pode atualizar `estoques` ou `movimentacoes_estoque`.** Testes devem verificar isso explicitamente.
- O preço unitário é snapshot do valor informado; alterações futuras em qualquer preço de produto não afetam o orçamento.
- Linhas duplicadas do mesmo produto são permitidas; não há consolidação automática nem constraint de unicidade por produto.

**Versionamento**

- `orcamentos.versao` começa em 1; na criação grava evento `criado` (`versao=1`) em `orcamento_historico`.
- Em `PUT` sobre orçamento `rascunho`: `versao` permanece `1` e grava evento `atualizado` (`versao=1`) em `orcamento_historico`, sem gerar linha em `orcamento_versoes`.
- Antes de qualquer alteração (`PUT`) em orçamento com status `enviado`, o servidor grava o estado anterior (versão corrente `v`) em `orcamento_versoes`, com `conteudo` JSONB autocontido (cabeçalho, itens, snapshots, subtotais e total), `motivo` obrigatório (`motivo_revisao`), `status='enviado'` e usuário responsável; em seguida incrementa `orcamentos.versao` para `v + 1`, persiste os novos dados e grava `versao_gerada` (versão `v`) e `atualizado` (versão `v + 1`) em `orcamento_historico`. Na transição `enviado → rascunho` (`PATCH /status`), o mesmo snapshot é gravado antes da mudança de status, com a justificativa em `motivo`, seguido de `versao_gerada` (`v`) e `status_alterado` (`v + 1`).
- O snapshot usa strings decimais canônicas para preço, subtotal e total, evitando perda de precisão na serialização JSON.
- A versão anterior permanece imutável e consultável.
- Política de edição e transição, conforme Opção A (decisão nº 5, 2026-12-02):
  - `rascunho`: editável; pode ser enviado ou cancelado com motivo.
  - `enviado`: editável com `motivo_revisao` obrigatório e geração de versão; pode ser aprovado, devolvido a rascunho com justificativa (nova versão) ou cancelado com motivo.
  - `aprovado`: imutável em `PUT`, `PATCH /status` e `DELETE` (retorna 409).
  - `cancelado`: imutável em qualquer operação (retorna 409).
- `PUT` rejeita qualquer alteração de status com 422; as transições ocorrem somente por `PATCH /status` ou `DELETE`, usando o mesmo `TRANSICOES_STATUS` nos repositórios memória e SQL.
- Não foi criada migration `0004`: `orcamento_historico.acao` já aceita `status_alterado` no modelo e na `0003`.
- A imutabilidade é garantida na aplicação; a proteção contra `UPDATE` direto ao banco depende de decisão futura (§13).

---

## 6. Autenticação e autorização

A implementação atual deve ser preservada. A expansão adiciona permissões no catálogo e as vincula aos papéis existentes pela migration `0003`. O seed do banco e o mapa `PERMISSOES_POR_PAPEL` de `app/services/autorizacao.py` devem ser atualizados juntos; caso contrário, o comportamento dos testes em memória divergirá do SQL.

### 6.1 Catálogo proposto

| Permissão | Domínio |
|---|---|
| `produto:ler` | Produtos — leitura (existente) |
| `produto:criar` | Produtos — criação (existente) |
| `produto:atualizar` | Produtos — atualização |
| `produto:excluir` | Produtos — desativação lógica |
| `referencia:ler` | Categorias, marcas, fabricantes, fornecedores — leitura |
| `referencia:gerenciar` | Categorias, marcas, fabricantes, fornecedores — escrita, desativação e reativação |
| `estoque:ler` | Estoque e histórico — leitura |
| `estoque:movimentar` | Movimentações — escrita |
| `estoque:conferir` | Conferência e reconstrução de saldo — leitura restrita |
| `veiculo:ler` | Veículos — leitura |
| `veiculo:gerenciar` | Veículos — escrita, desativação e reativação |
| `compatibilidade:ler` | Compatibilidades — leitura |
| `compatibilidade:confirmar` | Vínculos — confirmação |
| `compatibilidade:revogar` | Vínculos — desativação |
| `orcamento:ler` | Orçamentos — leitura |
| `orcamento:gerenciar` | Orçamentos — criação, edição, status, cancelamento e versionamento |
| `usuario:gerenciar` | Usuários (existente) |

### 6.2 Matriz por papel

| Permissão | `administrador` | `operador` |
|---|---:|---:|
| `produto:ler` | Sim | Sim |
| `produto:criar` | Sim | Sim |
| `produto:atualizar` | Sim | Sim |
| `produto:excluir` | Sim | Não |
| `referencia:ler` | Sim | Sim |
| `referencia:gerenciar` | Sim | Não |
| `estoque:ler` | Sim | Sim |
| `estoque:movimentar` | Sim | Sim |
| `estoque:conferir` | Sim | Não |
| `veiculo:ler` | Sim | Sim |
| `veiculo:gerenciar` | Sim | Não |
| `compatibilidade:ler` | Sim | Sim |
| `compatibilidade:confirmar` | Sim | Sim |
| `compatibilidade:revogar` | Sim | Não |
| `orcamento:ler` | Sim | Sim |
| `orcamento:gerenciar` | Sim | Sim |
| `usuario:gerenciar` | Sim | Não |

`operador` pode confirmar vínculos apenas em veículos já cadastrados por `administrador`. Essa decisão evita que o operador crie referências estruturais sem necessidade. Somente `administrador` revoga compatibilidades, conforme decisão 6 registrada na §12.3.

`produto:atualizar` cobre a reativação de produto; `veiculo:gerenciar` cobre cadastro, atualização, desativação e reativação de veículo; `referencia:gerenciar` cobre o ciclo completo das referências. Nenhuma dessas permissões permite alterar o catálogo de permissões nem o papel de outro usuário.

### 6.3 Preservação das garantias atuais

- `obter_sessao_atual` continua validando token opaco, hash, expiração, revogação e usuário ativo.
- `fabricar_exigir_permissao()` continua sendo usado para cada router.
- `garantir_permissao()` continua como segunda verificação explícita nos endpoints, padrão já adotado em produtos e usuários.
- Nenhuma lista de permissões enviada pelo cliente será aceita.
- Nenhuma credencial, segredo de assinatura ou usuário padrão será criado.
- A autorização é sempre decidida no backend; controles ocultos no frontend são apenas conveniência visual.
- A troca de papel passa a valer na próxima requisição porque o SQL lê as permissões do banco; não é necessário reemitir token, mas a sessão continua sujeita a expiração e revogação.
- O último administrador ativo continua protegido contra desativação e rebaixamento; a expansão não altera essa regra.

---

## 7. Frontend estático integrado

### 7.1 Estrutura

- `frontend/index.html` — casca da aplicação, navegação e regiões de conteúdo.
- `frontend/styles.css` — identidade visual e responsividade.
- `frontend/app.js` — rotas internas, chamadas à API, estados e tratamento de erros.
- Integração em `main.py` via `StaticFiles` montado em `/app` na etapa de implementação, preservando `GET /` JSON (`test_rota_raiz`).
- Como `StaticFiles` não injeta headers de segurança nem `Cache-Control`, `main.py` deverá incluir middleware HTTP próprio para aplicar CSP, headers de segurança e política de cache conforme §8.2 e §8.3.
- Sem CDN, sem fonte externa, sem biblioteca de UI e sem script inline.

### 7.2 Telas

1. Login.
2. Visão geral: contadores de produtos ativos, saldo total, orçamentos recentes e movimentações recentes, alimentados por `GET /api/estoque/resumo`, `GET /api/orcamentos?limit=5` e `GET /api/estoque/movimentacoes?limit=5`.
3. Produtos: listagem com filtros, formulário de criação/edição, confirmação de desativação com motivo e bloqueio quando houver saldo.
4. Referências: abas para categorias, marcas, fabricantes e fornecedores, com motivo obrigatório na desativação.
5. Estoque: saldo por produto, formulário de movimentação com motivo e `chave_operacao`, inventário inicial e conferência de saldo.
6. Orçamentos: cabeçalho, itens, subtotal, total, histórico e versões.
7. Compatibilidade: veículos e vínculos confirmados, com fonte, histórico e indicação de registros inativos.
8. Usuários: administração restrita a `usuario:gerenciar`.

### 7.3 Comportamento

- Token mantido apenas em memória da página; recarregar exige novo login.
- Todas as requisições usam `Authorization: Bearer <token>`.
- Requisições usam `cache: "no-store"`.
- Estados de carregamento em tabelas e formulários, com bloqueio do botão durante envio para evitar duplo clique.
- Erros 401/403/404/409/422/429 exibidos a partir de `detail`, sem expor dados recebidos.
- Operações críticas (desativar produto ou referência, movimentar estoque, desativar compatibilidade ou veículo, cancelar orçamento, desativar usuário) exigem confirmação textual e motivo quando aplicável.
- Controles visualmente ocultados por papel são também protegidos no backend.
- Layout responsivo com tabelas roláveis em telas estreitas.
- Nenhum dado de usuário é inserido via `innerHTML`; a renderização usa `textContent` e criação explícita de elementos DOM.
- Formulários usam `label` associado, mensagens de erro com `aria-live="polite"`, foco visível e navegação por teclado; a validação do cliente é conveniência, nunca substitui a do servidor.
- Nenhum handler inline (`onclick`, `onchange`) é usado; eventos são registrados por `addEventListener`.

### 7.4 Prevenção de XSS

- Dados vindos da API ou digitados pelo usuário são tratados como texto, nunca como HTML.
- Proibido `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `eval` e `new Function` com conteúdo dinâmico.
- Se for inevitável montar HTML, o conteúdo deve ser criado por APIs de DOM e os valores atribuídos por `textContent`.
- Atributos como `href` e `src` não podem ser preenchidos com valores arbitrários da API; URLs devem ser validadas contra caminhos internos permitidos.
- O backend continua responsável por validar e autorizar; a sanitização visual não substitui validação.

### 7.5 Identidade visual

Direção industrial sóbria:

- paleta: azul-petróleo escuro como base, âmbar de sinalização para ações e alertas, cinzas neutros para texto e superfícies;
- tipografia de sistema com rótulos em caixa alta e espaçamento consistente;
- tabelas densas, alinhamento rígido, bordas retas;
- sem gradientes decorativos, grão, neon, glassmorphism, emojis, sombras excessivas ou cards repetitivos;
- sem CDN, fonte externa ou biblioteca de UI;
- contraste e foco visíveis para navegação por teclado.

---

## 8. Segurança, privacidade e conformidade

### 8.1 Auditoria defensiva de AppSec

| # | Área | Avaliação e plano |
|---|---|---|
| 1 | Segredos e credenciais | Padrão atual sem segredo fixo, `.env` fora do repositório, URL de teste validada. Manter. Nenhuma senha ou token em log. |
| 2 | Banco e RLS | Modelo single-tenant; RLS não se aplica sem identificador de tenant. Manter role local de teste separada e opt-in destrutivo. Multi-tenancy/RLS não será implementado nesta etapa, conforme decisão 7 registrada na §12.3. |
| 3 | Autenticação | Argon2id, token opaco, hash SHA-256, expiração e revogação preservados; hash falso para usuário inexistente reduz enumeração por tempo. Limitação do rate limit em memória documentada em §8.4. |
| 4 | Autorização | Permissões no banco e verificadas no backend; novos routers usam `Depends`. Testes de 401 e 403 por domínio. O mapa em memória precisa espelhar o seed. |
| 5 | Injeções | SQLAlchemy com parâmetros; whitelist de ordenação; escape de `%`, `_` e `\` em `ILIKE`; Pydantic `extra="forbid"`. |
| 6 | XSS | Frontend sem `innerHTML` com dados dinâmicos; uso de `textContent`; sem scripts ou handlers inline; CSP restritiva. Backend não reflete entrada do usuário em HTML. |
| 7 | CSP e headers | CSP, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy` e `Permissions-Policy` aplicados por middleware HTTP em `main.py` (§8.2); HSTS apenas com HTTPS. |
| 8 | Cache | Respostas autenticadas e de autenticação com `Cache-Control: no-store` e `Pragma: no-cache` via middleware; frontend sem persistência de token. Detalhes em §8.3. |
| 9 | Exposição de dados | Erros padronizados sem `input`; validadores de novos schemas não devem interpolar valores recebidos nas mensagens de `ValueError`; respostas sem `senha_hash` nem `token`; CORS desabilitado por padrão e mesma origem. |
| 10 | SSRF e requisições externas | Não há integrações externas previstas; frontend usa mesma origem; sem webhooks. |
| 11 | Segurança de IA/LLM | Sistema não integra IA; `INSTRUCOES.md` proíbe IA integrada. Nenhum prompt, modelo externo ou dado enviado a terceiros. Item não aplicável, com evidência documental. |
| 12 | Lógica de negócio | Orçamento não toca estoque; compatibilidade exige confirmação; movimentação exige motivo e chave global; idempotência; bloqueio de linha; constraints de coerência; criação de orçamento só como rascunho; dupla desativação/reativação retorna 409. |
| 13 | Logs, auditoria e recuperação | Não registrar tokens, senhas nem corpos sensíveis; históricos append-only; movimentações imutáveis por trigger, incluindo `TRUNCATE`, e permissão; backups antes de alterar arquivos; rollback classificado em §4.5. |
| 14 | Dependências | Manter `requirements.txt`; qualquer nova dependência exige autorização, análise e atualização documental. Versões não estão fixadas; recomenda-se fixação e auditoria antes de produção, sem alterar nesta etapa. |
| 15 | CSRF | Não aplicável ao desenho atual: autenticação por `Authorization: Bearer`, sem cookie de sessão e sem CORS aberto. Se cookies forem adotados, exigirá token anti-CSRF e `SameSite`. |
| 16 | CORS | Nenhum middleware CORS será habilitado nesta fase; frontend e API compartilham origem. Origem externa futura exige allowlist explícita, credenciais e teste. |
| 17 | Abuso e tamanho de requisição | Limite de tentativas de login, validação de tamanho de campos, limite de itens por orçamento (`<= 200`) e paginação limitada. Limite de corpo deve ser configurado no proxy/servidor de implantação; o valor depende da infraestrutura e fica como decisão operacional. |

### 8.2 Política de CSP

CSP proposta para o frontend servido pelo próprio FastAPI (aplicada por middleware HTTP em `main.py`, inclusive sobre respostas servidas por `StaticFiles`):

```text
default-src 'self';
script-src 'self';
style-src 'self';
img-src 'self' data:;
font-src 'self';
connect-src 'self';
object-src 'none';
base-uri 'none';
frame-ancestors 'none';
form-action 'self';
```

- Não usar `unsafe-inline` nem `unsafe-eval`.
- Se algum dia for necessário script inline, usar nonce ou hash; isso exige decisão e teste próprios.
- `frame-ancestors 'none'` complementa `X-Frame-Options: DENY`.
- A CSP deve ser entregue em todas as respostas HTML, incluindo a página inicial de `/app`.

Headers adicionais propostos:

```text
X-Content-Type-Options: nosniff
X-Frame-Options: DENY
Referrer-Policy: no-referrer
Permissions-Policy: camera=(), microphone=(), geolocation=()
```

HSTS (`Strict-Transport-Security`) somente quando houver HTTPS real; não aplicar em desenvolvimento local via HTTP.

### 8.3 Cache de respostas sensíveis

- Todas as respostas de `/api/auth/*` e de rotas `/api/*` autenticadas (incluindo erros 401/403): `Cache-Control: no-store`, `Pragma: no-cache`, aplicadas por middleware HTTP em `main.py`.
- Respostas que variam por `Authorization` devem incluir `Vary: Authorization` quando qualquer cache intermediário for permitido; com `no-store`, o cache não deve reter a resposta.
- Respostas com dados pessoais ou comerciais não devem ser armazenadas por proxies ou navegador.
- `index.html` e assets estáticos em `/app` sem versionamento de nome devem receber `Cache-Control: no-cache` via middleware para permitir revalidação.
- Arquivos estáticos com nome versionado podem ter cache longo; sem versionamento, usar `no-cache`.
- O frontend não usa `localStorage` nem `sessionStorage` para token.

### 8.4 Limitação do controle de tentativas de login

Fato confirmado: o limitador atual é em memória, por processo. Consequências:

- Não funciona de forma consistente com múltiplos processos ou instâncias.
- Reinício do processo zera o estado.
- Ataque distribuído entre instâncias pode contornar o limite.
- Em implantação atrás de proxy reverso, `request.client.host` pode refletir o IP do proxy se não houver configuração explícita de proxies confiáveis; não confiar cegamente em `X-Forwarded-For` enviado pelo cliente.
- O dicionário interno `_tentativas` atualmente limpa entradas por chave apenas quando a mesma chave volta a ser consultada; sob abuso com logins variados, pode crescer em memória até reinício.

Mitigações propostas, sem implementar nem instalar dependência nesta etapa:

- Manter o limitador atual como primeira barreira.
- Reconhecer que a chave atual `login|IP` permite variar o login e contornar o limite por IP; adicionar limite por IP e por login são propostas distintas, bem como limpeza periódica ou teto de chaves expiradas em `_tentativas`.
- Documentar que a implantação inicial deve ser single-process ou com afinidade de sessão, se isso for aceitável.
- Para múltiplas instâncias, avaliar armazenamento compartilhado (por exemplo, Redis) em decisão humana separada, com autorização de dependência.
- Registrar tentativas falhas e bloqueios sem gravar senha nem token.
- Considerar limite por login e por IP, com janela e bloqueio progressivo; valores exatos dependem de decisão operacional.
- Não prometer proteção distribuída enquanto o limitador for local.

### 8.5 Auditoria de alterações e desativações

Eventos registrados nas tabelas de histórico:

- criação, atualização, desativação e reativação de produtos;
- criação, atualização, desativação e reativação de categorias, marcas, fabricantes e fornecedores;
- criação, atualização, desativação e reativação de veículos;
- confirmação e desativação de compatibilidades; a reativação não gera evento próprio: cria um novo vínculo com evento `confirmada` e novo `confirmado_por_usuario_id`;
- criação, atualização, mudança de status, geração de versão e cancelamento de orçamentos;
- toda movimentação de estoque, incluindo inventário inicial e ajustes.

Cada evento contém usuário, data/hora e, quando aplicável, motivo e observação. Logs de aplicação não substituem essas tabelas e não devem conter token, senha ou payload sensível.

### 8.6 LGPD, Marco Civil e retenção

- Não foi encontrado processamento de dados sensíveis: não há CPF, RG, telefone, e-mail, biometria ou pagamento no modelo atual.
- `login` e `cliente_nome` podem ser dados pessoais e devem ser tratados com finalidade determinada, minimização e controle de acesso.
- **Não há declaração de conformidade com LGPD/ANPD ou Marco Civil da Internet.** Conformidade exige decisões do controlador, base legal, política de retenção, atendimento a direitos do titular e evidências operacionais.
- **LGPD (Lei nº 13.709/2018, arts. 15 e 16):** o término do tratamento depende de finalidade alcançada, desnecessidade/pertinência, fim do período definido ou outras hipóteses legais; após o término, os dados devem ser eliminados dentro dos limites técnicos, salvo hipóteses legais de conservação. A lei não define um prazo único para todos os dados deste sistema. A finalidade, base legal, prazos por categoria e exceções de conservação dependem do controlador e de validação jurídica. [Texto legal oficial](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm).
- **Marco Civil da Internet (Lei nº 12.965/2014, arts. 15 e 16):** o prazo de guarda de seis meses do art. 15 se aplica ao provedor de aplicações que se enquadre nos requisitos legais (pessoa jurídica, atividade organizada, profissional e com fins econômicos); a aplicação isolada em rede interna não permite concluir automaticamente que essa obrigação se aplica. Se houver publicação ou oferta pela internet, confirmar o enquadramento e os registros exigidos antes da operação. O sistema atualmente não mantém tabela persistente de logs de acesso/IP. [Texto legal oficial](https://www.planalto.gov.br/ccivil_03/_ato2011-2014/2014/lei/l12965.htm).
- Pendência humana (§12.3, decisão 2): o controlador deve decidir e registrar (a) finalidades e bases legais por categoria; (b) prazos para usuários, sessões, orçamentos, movimentações e históricos, incluindo bloqueios por obrigações legais/contencioso; (c) processo de atendimento aos titulares, responsável e canal de contato; (d) se e como logs de acesso serão coletados, protegidos e retidos após decisão sobre o enquadramento no Marco Civil; e (e) destinação de backups. Até haver decisão e validação jurídica, não implementar expurgo ou anonimização automática nem declarar conformidade. A decisão 3 permanece: `cliente_nome` é texto livre, sem CPF/CNPJ nesta etapa.
- Medidas de projeto já compatíveis com boas práticas: minimização de campos, segregação por permissão, histórico restrito, ausência de terceiros e armazenamento local.
- Enquanto a retenção não for definida, não criar rotina automática de expurgo nem anonimização. A migration `0005` guarda hash de login+origem e instante da tentativa; tentativas com mais de 15 minutos deixam de contar, mas a remoção física é oportunista, executada na próxima falha de login, sem prazo máximo garantido. O controlador ainda precisa decidir se essa limpeza oportunista basta ou se deve haver expurgo periódico com retenção documentada. A retenção de sessões expiradas e dos demais históricos também não está definida.
- Direitos do titular, base legal, encarregado e prazo de resposta são decisões jurídicas/organizacionais, não técnicas; o design não as presume.
- Resposta a incidente deve prever registro do ocorrido, contenção, avaliação de risco e comunicação quando exigida (inclusive à ANPD e titulares, quando aplicável); o canal e o prazo dependem de decisão humana.
- Logs e históricos não devem ser usados para finalidade diferente da operação e auditoria; acesso continua restrito por permissão.

---

## 9. Estratégia de testes

### 9.1 Categorias

- **Unitários:** SKU, nomes de referência, cálculo de saldo, cálculo de subtotal/total, validação de confirmação, hash de idempotência, regras de desativação.
- **API:** autenticação, autorização, códigos 200/201/204/404/409 (inclusive dupla desativação/reativação)/422, paginação, filtros, formato de erro (`{"type","loc","msg"}`), ausência de `input`, ausência de valor recebido em `ValueError` e preservação de `ProdutoResposta`/`ProdutoValidado`.
- **SQL com opt-in:** constraints, índices únicos, índice de expressão de veículos (`btrim`/`lower`), FK composta `fk_movimentacoes_origem_mesmo_produto`, transações, `FOR UPDATE`, integridade referencial, triggers de imutabilidade, seeds da `0003`.
- **Concorrência:** duas primeiras movimentações simultâneas no mesmo produto; duas requisições simultâneas com a mesma `chave_operacao` (mesmo produto e produtos diferentes, verificando que não fica linha órfã em `estoques`).
- **Idempotência:** mesma chave e mesmos dados devolve o resultado original após `ROLLBACK`; mesma chave com dados diferentes retorna 409 após `ROLLBACK`; replay não cria nova movimentação nem linha órfã.
- **Conferência:** saldo reconstruído pela soma dos deltas e pela cadeia de saldos; divergência é detectada sem correção automática.
- **Integridade:** exclusão lógica preserva histórico; exclusão física não é permitida onde há FK; produto com saldo positivo não pode ser desativado; dupla desativação e dupla reativação retornam 409 sem sobrescrever auditoria.
- **Orçamentos:** snapshots de nome (`String(150)`), SKU, descrição, quantidade, preço e subtotal; descrição do usuário preservada quando informada e herdada do produto quando omitida; `itens` vazio ou `> 200` retorna 422; `enviado` exige `motivo_revisao` e versiona `v -> v + 1`; `DELETE` exige motivo; nenhuma rota altera `estoques` ou `movimentacoes_estoque`.
- **Compatibilidade:** sem `confirmado: true` não há vínculo; fonte obrigatória; ausência de seed; desativação de produto/veículo desativa vínculos ativos; inativos não aparecem como válidos; reativação cria novo vínculo.
- **Veículos:** cadastro manual; índice de expressão; histórico de criação, atualização, desativação e reativação; motivo obrigatório na desativação; normalização de `versao` vazia para `None`.
- **Referências:** desativação bloqueada quando há produto ativo vinculado; fornecedor sem vínculo com produto; reativação explícita; histórico consultável.
- **Numéricos:** quantidade e preço nos limites; subtotal dentro de `Numeric(18,2)`; total em `Decimal`; tentativa de estouro retorna 422.
- **Orçamento — criação:** status diferente de `rascunho` retorna 422; duplicidade de produto no mesmo orçamento é permitida; descrição herda a do produto quando omitida; produto inativo retorna 422.
- **Histórico:** `UPDATE`, `DELETE` e `TRUNCATE` falham em todas as tabelas históricas; checks de domínio funcionam; motivo `NULL`, em branco ou `> 500` caracteres é rejeitado na desativação.
- **Permissões:** matriz SQL e mapa em memória produzem o mesmo resultado; operador não revoga compatibilidade; operador não acessa conferência de estoque.
- **Migrações:** `upgrade`, `downgrade` e novo `upgrade` somente em banco isolado e descartável; comparação modelo ↔ migration (incluindo evolução do AST checker de `test_produto_sql.py` para `0001 + 0003` sem alterar `0001`); `alembic check` com índices funcionais/parciais espelhados; downgrade remove triggers, função, índices, FKs/checks aditivos e colunas na ordem de §4.5.
- **Recuperação:** restauração do schema isolado após suíte destrutiva.
- **Segurança:** token não em log, 401/403, schemas com `extra="forbid"`, erros sem valores recebidos, middleware HTTP aplicando CSP/headers/`Cache-Control: no-store` em `/api/*` e `no-cache` em `/app/*`, `GET /` preservado, CSRF não aplicável sem cookie; CORS desabilitado.
- **Frontend:** arquivos locais, ausência de CDN e de script inline, uso de `textContent`, presença dos fluxos, uso de `Bearer`, acessibilidade básica e ausência de handlers inline.

### 9.2 Opt-in destrutivo

Testes SQL dependem de:

- `SQLAlchemy` e `psycopg` instalados;
- `MACCHINA_TESTES_BANCO=1` no ambiente;
- `MACCHINA_TEST_DATABASE_URL` apontando para `postgresql+psycopg`, host local, porta explícita, usuário definido e caminho exatamente `/macchina_engine_teste`;
- URL diferente do banco da aplicação;
- validação de `current_user` e `current_database()` antes de qualquer escrita.

Sem essas condições, testes destrutivos devem permanecer ignorados.

### 9.3 Critérios objetivos de aceitação

| Domínio | Critério |
|---|---|
| Referências | CRUD protegido; desativação lógica com motivo e histórico; duplicidade e dupla alteração 409; inativo não referenciável; desativação bloqueada com produto ativo |
| Produtos | PUT, reativação, histórico e DELETE funcionando; contrato de `ProdutoValidado` e omissão de timestamps em `ProdutoResposta` preservados; SKU duplicado 409; histórico preservado; desativação bloqueada com saldo positivo |
| Estoque | Saldo correto; motivo e chave obrigatórios; saída sem saldo 409; ajuste pode zerar; inventário inicial auditado; chave global duplicada tratada com rollback limpo (sem `estoques` órfão); FK composta de origem; concorrência estável; conferência detecta divergência; resumo disponível |
| Veículos | Cadastro manual; sem seed; unicidade por índice de expressão com `btrim`/`lower`; desativação lógica com motivo; histórico completo |
| Compatibilidade | Confirmação explícita com fonte e usuário; histórico; nenhum vínculo inferido; inativos não aparecem como válidos; reativação exige nova confirmação |
| Orçamentos | Criação só como rascunho; `1 <= len(itens) <= 200`; snapshots de nome/SKU/descrição/quantidade/preço/subtotal; total correto; versões `v -> v+1` preservadas com `motivo_revisao`; cancelamento com motivo; nenhuma movimentação de estoque; faixas numéricas respeitadas |
| Frontend | Fluxos principais navegáveis em `/app` sem quebrar `GET /`; erros legíveis; sem CDN nem script inline; token em memória; renderização sem `innerHTML`; acessibilidade básica |
| Segurança | 401/403 por rota; sem segredo em log; schema fecha campos extras e não vaza entrada em `ValueError`; middleware aplica CSP e `no-store`/`no-cache`; CORS desabilitado; CSRF não aplicável sem cookie |
| Banco | `alembic upgrade head`; `down` estrutural apenas em isolado; `alembic check` sem divergência; triggers de imutabilidade e `TRUNCATE` ativos |

### 9.4 Comando de suíte e restauração

Na etapa de implementação, executar dentro de `backend/`:

```bash
python -B -m unittest discover -s tests -p "test_*.py"
```

Com opt-in no ambiente, executar a mesma suíte após definir as duas variáveis. Após a suíte destrutiva, restaurar somente o banco isolado:

```sql
DROP SCHEMA public CASCADE;
CREATE SCHEMA public;
ALTER SCHEMA public OWNER TO macchina_teste;
```

Depois:

```bash
alembic upgrade head
```

Nenhum desses comandos foi executado nesta revisão.

### 9.5 Matriz de rastreabilidade

A matriz abaixo liga requisito, decisão, componente, regra, risco, critério e teste. `Confirmado` significa verificado no código atual; `proposto` significa decisão deste design ainda não implementada; `pendente` depende de decisão humana; `bloqueado` não pode ser implementado antes da decisão.

| Requisito | Decisão técnica | Componente/tabela | Regra de negócio | Risco tratado | Critério de aceitação | Teste necessário | Status |
|---|---|---|---|---|---|---|---|
| SKU obrigatório e único | `normalizar_sku()` + `uq_produtos_sku` | `produtos`, `produto_service` | SKU em maiúsculas, 3–40, letras/números/hífen | Duplicidade e normalização divergente | Cadastro e consulta preservados; duplicado 409 | Unitário e API existentes | Confirmado |
| Atualização controlada de produto | `PUT` com schema sem campos de desativação | `api/produtos.py`, `produto_historico` | Alterar cadastro sem burlar `ativo`; preservar contrato de resposta | Escalonamento por campo oculto ou quebra de contrato | PUT válido 200; campo extra 422; evento histórico | API + SQL | Proposto |
| Desativação de produto | `DELETE` lógico + bloqueio de saldo | `produtos`, `estoques`, `produto_historico` | Saldo > 0 bloqueia; motivo obrigatório; dupla desativação/reativação 409 | Perda de histórico, saldo órfão e sobrescrita | 409 com saldo ou já inativo; 204 sem saldo; histórico presente | API + SQL | Proposto |
| Estoque append-only | Movimentação + cache de saldo + FK composta | `movimentacoes_estoque`, `estoques` | Saldo é derivado; origem do mesmo produto; histórico imutável | Alteração sem registro ou origem cruzada | Soma dos deltas = saldo; UPDATE/DELETE/TRUNCATE falham | SQL + integração | Proposto |
| Concorrência na primeira movimentação | Lock produto → `ON CONFLICT` → lock estoque | `produtos`, `estoques` | Serialização por produto; rollback total em erro/conflito | Corrida, saldo perdido e linha órfã | Duas transações simultâneas geram saldo correto | Concorrência SQL | Proposto |
| Idempotência de movimentação | `chave_operacao` global + `dados_hash` | `movimentacoes_estoque` | Mesma chave/dados = replay; dados diferentes = 409 | Duplicidade e replay cruzado | Uma única movimentação por chave; replay identificado sem linha órfã | API + SQL + concorrência | Proposto |
| Inventário inicial | Tipo `inventario` | `movimentacoes_estoque` | Só primeira movimentação; zero gera trilha | Saldo inicial sem auditoria | Movimentação com motivo, usuário e saldo 0→N | API + SQL | Proposto |
| Conferência de saldo | Soma de deltas + `LAG` | `movimentacoes_estoque` | Divergência reportada, não corrigida por UPDATE | Inconsistência silenciosa | Consulta detecta divergência; ajuste é nova movimentação | SQL | Proposto |
| Snapshot de orçamento | Colunas de snapshot no item | `orcamento_itens` | Nome (`String(150)`), SKU, descrição, quantidade, preço e subtotal congelados | Mudança de cadastro alterar histórico | Produto alterado não muda item; cliente não envia snapshot | API + SQL | Proposto |
| Versionamento de orçamento | `orcamento_versoes` JSONB | `orcamento_versoes`, `orcamento_historico` | Versão `v` salva antes de `v+1`; cancelamento com motivo | Edição destruir documento enviado | Versão antiga consultável e imutável | API + SQL | Proposto |
| Orçamento não altera estoque | Separação de repositórios e teste de estado | `estoques`, `movimentacoes_estoque` | Nenhuma rota de orçamento escreve estoque | Baixa indevida | Estado antes = depois em todas as operações | API + SQL | Proposto |
| Unicidade de veículo | Índice único de expressão com `btrim`/`lower` | `veiculos`, `ux_veiculos_chave` | Marca/modelo/versão/anos normalizados | Duplicidade lógica por caixa ou espaços | Inserção duplicada falha; variação de caixa/espaço não duplica | SQL | Proposto |
| Compatibilidade confirmada | Rota exige `confirmado: true`, fonte e usuário | `compatibilidades`, histórico | Nenhum vínculo inferido ou seed | Compatibilidade falsa | Sem confirmação 422; histórico com fonte e usuário | API + SQL | Proposto |
| Desativação de referência | Bloqueio com produto ativo | `categorias`, `marcas`, `fabricantes`, `produtos` | Não deixar produto ativo apontando para inativo | Referência inválida | 409 enquanto houver vínculo ativo ou já inativo | API + SQL | Proposto |
| Sessão e autenticação | Token opaco + hash + expiração/revogação | `sessoes`, `seguranca.py` | 30 min; logout e desativação revogam | Token persistido ou roubado | 401 após expiração/revogação | Testes existentes + API | Confirmado |
| Permissões por domínio | Seed SQL + `PERMISSOES_POR_PAPEL` | `permissoes`, `papel_permissao`, `autorizacao.py` | Backend decide; operador não revoga | Escalonamento e divergência SQL/memória | 403 por domínio; mapa e banco iguais | API + SQL | Proposto |
| XSS/CSP/cache | DOM seguro + middleware CSP e `no-store`/`no-cache` | `frontend/`, `main.py` | Dados sempre texto; sem inline | Execução de script e vazamento por cache | CSP presente; sem `innerHTML`; token só em memória | Estático + API + navegador | Proposto |
| Preço mestre | Preço digitado no item; sem preço mestre em `produtos` | `produtos`/`orcamento_itens` | Preço informado e congelado no item | Preço inconsistente | Decisão 1 registrada; automação não implementada | Revisão humana | Encerrado |
| Transições de status | Opção A implementada em 2026-12-02 | `orcamentos`, `PATCH /status`, `DELETE` | Fluxo comercial definido pelo usuário | Orçamento aprovado editado indevidamente | Transições documentadas e testadas | API (memória) + revisão humana | Encerrado (Opção A implementada e testada) |
| Retenção/LGPD/Marco Civil | Nenhuma rotina automática | Usuários, sessões, orçamentos, históricos | Base legal e prazo não definidos | Dado mantido além do necessário | Política aprovada e implementada | Revisão jurídica/operacional | Aberto (decisão 2) |
| Multi-tenancy/RLS | Single-tenant adotado; uma loja por instalação/base | Todas as tabelas | Sem `tenant_id` nesta etapa | Vazamento entre lojas se houver multi-tenant | Decisão 7 registrada; expansão futura é evolução arquitetural específica | Revisão humana + SQL | Encerrado |
| Moeda/precisão | BRL, duas casas decimais e `ROUND_HALF_UP` | `orcamento_itens`, respostas | Moeda e arredondamento definidos na decisão 8 | Divergência financeira | Decisão 8 registrada; aplicação consistente em futuras alterações de cálculo | Revisão humana + API | Encerrado |
| Atributos de veículo | Campos atuais preservados | `veiculos` | Sem motorização/FIPE nesta etapa | Compatibilidade imprecisa | Decisão 10 registrada; ampliação não implementada | Revisão humana + SQL | Encerrado |
| Relação fornecedor-produto | Sem FK nesta fase | `fornecedores`, `produtos` | Sem vínculo nesta etapa | Vínculo comercial inventado | Decisão 9 registrada; vínculo não implementado | Revisão humana + SQL | Encerrado |
| `cliente_nome` PF/PJ | Texto livre, sem CPF/CNPJ e sem cadastro formal | `orcamentos` | Identificação interna sem dados sensíveis | Tratamento LGPD inadequado | Decisão 3 registrada; validação PF/PJ não implementada | Revisão humana + API | Encerrado |
| Revogação por operador | Apenas administrador revoga | `compatibilidade:revogar` | Segregação de funções | Revogação indevida | Decisão 6 registrada; matriz de permissão mantida | Revisão humana + API | Encerrado |

---

## 10. Ordem de implementação proposta

> Sequência válida somente após revisão e aprovação deste design.

| # | Etapa | Objetivo | Arquivos/módulos envolvidos | Dependências | Riscos | Testes | Conclusão | Recuperação |
|---|---|---|---|---|---|---|---|---|
| 1 | Aprovação do modelo | Validar este documento e as pendências humanas | Este documento | Revisão humana | Decisão de preço, retenção e status | Revisão | Aprovação registrada | Refazer documento |
| 2 | Backup e ambiente | Proteger arquivos e confirmar cluster local | `%TEMP%`, cluster PostgreSQL isolado | Aprovação | Cluster não verificado nesta revisão | Verificação de porta | Backup listado | Restaurar backup |
| 3 | Migration `0003` | Evoluir schema, permissões, triggers e índices | `migrations/versions/0003_operacoes.py`, modelos, `tests/test_produto_sql.py` | Etapa 2 | Falha parcial; downgrade destrutivo; índice sobre dados duplicados; quebra do AST checker de `0001` | Upgrade em isolado; downgrade apenas em banco descartável; verificação prévia de dados; comparador `0001+0003` | `alembic check` OK; triggers de UPDATE/DELETE/TRUNCATE ativos | Backup/restore ou nova migration; restore do schema isolado |
| 4 | Referências | CRUD de categorias, marcas, fabricantes, fornecedores | `api/referencias.py`, schemas, serviços, repositórios | Etapa 3 | Exclusão física acidental; desativação com produto ativo | API + SQL | CRUD, motivo, bloqueio de vínculo e histórico OK | Reverter arquivos via backup |
| 5 | Produtos | PUT/DELETE/reativar controlados e histórico | `api/produtos.py`, schemas, repositórios | Etapa 4 | Perda de histórico; desativação com saldo; quebra de `ProdutoResposta` | API + SQL | PUT/DELETE/reativar, histórico e bloqueio de saldo OK | Reverter arquivos |
| 6 | Estoque | Movimentações atômicas, idempotentes e auditáveis | `api/estoque.py`, models, serviços, repositórios | Etapas 3 e 5 | Corrida na primeira linha; replay; linha órfã; saldo negativo; chave global | API + SQL + concorrência + conferência + imutabilidade | Regras, lock, rollback, idempotência, conferência e resumo OK | Restore do isolado |
| 7 | Veículos e compatibilidade | Cadastro manual, índice de expressão, histórico e confirmação explícita | `api/compatibilidade.py`, models, serviços | Etapas 3 e 5 | Compatibilidade inferida; duplicidade; reativação sem nova confirmação | API + SQL | Confirmação, fonte, histórico, inativação e reativação OK | Reverter arquivos |
| 8 | Orçamentos | Snapshot, versionamento, máquina de estados e isolamento do estoque | `api/orcamentos.py`, repositórios, schemas, frontend | Etapas 3, 5 e 7; decisão 5 concluída na aplicação | Baixa indevida; edição de aprovado; estouro numérico | API (memória) + SQL real pendente | Total, snapshots, versões, faixas, transições e imutabilidade do estoque OK na aplicação | Reverter arquivos |
| 9 | Frontend | Interface integrada, sem XSS, com CSP e acessibilidade | `frontend/index.html`, `styles.css`, `app.js`, `main.py` | Etapas 4–8 | Design genérico; token persistido; XSS; falta de middleware de CSP/cache | Testes estáticos, API de headers, navegação e contraste | Fluxos, identidade, middleware CSP/cache e acessibilidade básica OK | Reverter arquivos |
| 10 | Validação final | Suíte completa, AppSec, documentação | `INSTRUCOES.md`, `docs/`, testes | Etapas anteriores | Contagem não executada; alegação sem evidência | Suíte com/sem opt-in | Evidência real coletada; pendências humanas atualizadas | Restore + backup |

---

## 11. Questões técnicas obrigatórias

### 11.1 Como impedir inconsistências em movimentações simultâneas, inclusive na primeira?

A linha de `estoques` pode não existir. O lock sobre linha inexistente não protege nada. A solução proposta é serializar pelo **produto**, que sempre existe:

1. `SELECT id, ativo FROM produtos WHERE id = :id FOR UPDATE`.
2. Consultar a `chave_operacao` global; se já existir, executar `ROLLBACK` e devolver replay (mesmo `produto_id` e `dados_hash`) ou 409 `chave_operacao_reutilizada` (qualquer diferença).
3. Validar `ativo = true` para nova movimentação.
4. `INSERT INTO estoques ... ON CONFLICT (produto_id) DO NOTHING`.
5. `SELECT ... FROM estoques WHERE produto_id = :id FOR UPDATE`.
6. Calcular, inserir movimentação em `SAVEPOINT` e atualizar saldo na mesma transação.

A ordem de locks é sempre produto → estoque. Duas primeiras movimentações simultâneas são serializadas; a segunda lê o saldo já confirmado pela primeira. Em qualquer conflito ou erro após o passo 4, executa-se `ROLLBACK` integral da transação externa para impedir linha órfã em `estoques`. A constraint `ck_movimentacoes_coerencia` e a `ck_estoques_saldo_nao_negativo` impedem inconsistência mesmo se o serviço falhar.

### 11.2 Como preservar o histórico quando produtos e cadastros forem desativados?

Desativação lógica por `ativo=false`, com usuário, data/hora, motivo e evento em histórico. FKs permanecem `RESTRICT`, e nenhuma rota apaga registros referenciados. Movimentações, compatibilidades, orçamentos e seus históricos continuam legíveis. Listagens omitem inativos por padrão, com opção explícita de incluí-los. Produto com saldo positivo não pode ser desativado sem ajuste controlado para zero. Dupla desativação ou dupla reativação retorna 409 sem sobrescrever a auditoria anterior.

### 11.3 Como recuperar o banco se uma migration falhar?

Distinguir os cenários:

- **Banco isolado e descartável:** verificar `alembic current`, corrigir a migration, restaurar `public` com `DROP SCHEMA public CASCADE; CREATE SCHEMA public; ALTER SCHEMA public OWNER TO macchina_teste;`, executar `alembic upgrade head` e validar `alembic check`.
- **Produção:** não executar `downgrade` destrutivo. Restaurar backup íntegro ou aplicar migration corretiva `0004`, com autorização, janela e backup prévio.
- **Falha parcial:** o Alembic deve reverter a transação; se o schema ficar inconsistente, a recuperação é backup/restore, não edição manual não versionada.

### 11.4 Como impedir que uma operação duplicada gere movimentações repetidas?

`chave_operacao` é obrigatória e única globalmente. O servidor grava `dados_hash` com os dados canônicos, incluindo `usuario_id`. Comportamento:

- mesma chave e mesmo hash: devolve o resultado original, sem nova movimentação;
- mesma chave e hash diferente: 409, sem escrita;
- requisições simultâneas: a unique constraint permite apenas uma inserção; a outra faz `ROLLBACK TO SAVEPOINT`, relê a movimentação pela chave, executa `ROLLBACK` integral da transação externa (evitando linha órfã em `estoques`) e compara `produto_id` e `dados_hash`.

A chave global impede replay por outro usuário ou em outro produto. A resposta de replay deve ser explicitamente identificada.

### 11.5 Como preservar os preços e a apresentação histórica dos orçamentos?

Cada item grava `produto_id`, `produto_nome`, `produto_sku`, `quantidade`, `preco_unitario`, `descricao` e `subtotal` no momento da elaboração. O total é a soma dos subtotais persistidos. Alterações posteriores no cadastro do produto não alteram o item histórico. Orçamentos enviados ou aprovados geram versão imutável em `orcamento_versoes` antes de qualquer alteração permitida. **Pendência:** definir se existirá preço mestre no produto e sua semântica; enquanto não houver decisão, o preço é informado no item.

### 11.6 Como garantir que nenhuma compatibilidade veicular seja apresentada sem confirmação?

A linha de compatibilidade só é criada por rota autenticada com `confirmado: true`, `fonte` obrigatória e registro de quem confirmou. Não há seed, importação, inferência por nome/modelo ou campo booleano que permita estado “não confirmado”. A API de leitura expõe apenas registros ativos cujo produto e veículo também estejam ativos, além do histórico de confirmação. Desativação de produto ou veículo desativa os vínculos ativos na mesma transação.

### 11.7 Como impedir que operações de orçamento alterem o estoque?

Nenhuma rota de orçamento chama repositório de estoque. Testes específicos capturam o estado de `estoques` e `movimentacoes_estoque` antes e depois de criar, atualizar, mudar status, versionar e cancelar orçamento, exigindo igualdade. Constraints e revisão de código reforçam a separação.

### 11.8 Como conferir e reconstruir o saldo a partir do histórico?

A conferência soma os deltas das movimentações e verifica a cadeia de `saldo_anterior`/`saldo_posterior`. O saldo reconstruído deve coincidir com `estoques.saldo`. Divergência é apenas reportada; a correção é uma nova movimentação de `ajuste` com motivo, chave e usuário. A consulta é somente leitura e exige `estoque:conferir`.

### 11.9 Como garantir a imutabilidade do histórico no banco?

Triggers `BEFORE UPDATE OR DELETE` e `BEFORE TRUNCATE` em todas as tabelas históricas, além de permissões restritas à role da aplicação. Se a aplicação usar a role proprietária, os triggers são a proteção efetiva, porque `GRANT` não limita o proprietário. Testes tentam alterar, apagar e truncar registros e exigem falha. `estoques` permanece mutável por ser cache; sua fonte é o histórico.

### 11.10 Como registrar o inventário inicial?

Movimentação `inventario`, com quantidade conferida `>= 0`, motivo obrigatório, `chave_operacao`, usuário e data/hora. Só é aceita como primeira movimentação do produto. Contagem zero gera movimentação com quantidade zero, preservando a trilha. Contagens posteriores usam `ajuste`.

### 11.11 Como versionar orçamentos enviados ou aprovados?

Antes de alteração permitida em `enviado` (PUT) e na devolução `enviado → rascunho` (PATCH), o servidor grava a versão corrente `v` em `orcamento_versoes` com snapshot JSONB completo, justificativa obrigatória e usuário, incrementa `orcamentos.versao` para `v + 1` e registra `versao_gerada` (`v`) e `atualizado`/`status_alterado` (`v + 1`) em `orcamento_historico`. A versão anterior é imutável e consultável. A política definitiva (Opção A) está implementada: aprovado e cancelado não são editáveis nem mudam de status.

### 11.12 Como impedir desativação de produto com saldo positivo?

O serviço verifica `estoques.saldo` dentro da mesma transação da desativação. Se `saldo > 0`, retorna 409. O procedimento controlado é ajustar o saldo para zero com movimentação auditada e motivo, e só então desativar. Não há transferência automática nem exclusão de saldo.

### 11.13 Como classificar corretamente a migration e o rollback?

A `0003` tem reversão **estrutural**, mas o `downgrade` com dados é **destrutivo**. Em produção, recuperação é por backup ou migration corretiva; `downgrade` não é procedimento normal. Testes de downgrade só em banco isolado, descartável e identificado antes da operação. O `downgrade` remove triggers, função, índices, permissões, tabelas e colunas/constraints aditivas na ordem descrita em §4.5.

### 11.14 Como o histórico de veículos é preservado?

Toda criação, atualização, desativação e reativação de veículo grava `veiculo_historico` com `usuario_id`, `criado_em` e motivo na desativação. A tabela é append-only e protegida pelos mesmos triggers de `UPDATE`, `DELETE` e `TRUNCATE`. A desativação do veículo também desativa compatibilidades ativas na mesma transação.

### 11.15 Como impedir estouro de precisão nos orçamentos?

A quantidade é limitada a 1.000.000 e o preço unitário a 9.999.999,99; o subtotal usa `Numeric(18,2)` e é calculado com `Decimal`. A validação ocorre antes da persistência e retorna 422 fora da faixa. O total é somado em `Decimal` e serializado como string decimal no snapshot. Moeda e arredondamento seguem a decisão 8 registrada na §12.3: BRL, duas casas decimais e `ROUND_HALF_UP`, a ser aplicado consistentemente em futuras alterações de cálculo.

### 11.16 O que acontece ao desativar uma referência usada por produto ativo?

A operação é bloqueada com 409. O produto deve ser desvinculado ou desativado antes; nenhum vínculo é removido automaticamente. Isso evita produto ativo apontando para categoria, marca ou fabricante inativo. Fornecedores não têm vínculo com produtos nesta fase e seguem a regra geral de desativação.

### 11.17 Como impedir que um orçamento nasça aprovado?

`POST /api/orcamentos` aceita somente `rascunho`; qualquer outro status retorna 422. A aprovação passa por `PATCH /status` (`enviado → aprovado`), com permissão `orcamento:gerenciar`, regra explícita e auditoria em `orcamento_historico` — nunca pela criação direta.

---

## 12. Decisões arquiteturais e de negócio

### 12.1 Decisões arquiteturais preservadas

- Extensão incremental do backend FastAPI existente, sem microsserviços.
- SQLAlchemy e Alembic existentes.
- Repositórios e serviços separados, com implementação em memória para testes e SQL para aplicação.
- Autenticação e autorização atuais preservadas.
- Estoque baseado em movimentações auditáveis, com saldo cacheado.
- Orçamentos sem qualquer alteração de estoque.
- Compatibilidade exclusivamente confirmada.
- Frontend estático integrado, sem bibliotecas externas desnecessárias.
- Permissões no banco e verificadas no servidor.

### 12.2 Decisões técnicas propostas nesta revisão

- Migration `0003` aditiva, com reversão estrutural e rollback destrutivo explicitamente classificados.
- `chave_operacao` obrigatória e **global** em toda movimentação, com `dados_hash`, replay idempotente e `ROLLBACK` total para impedir linha órfã em `estoques`.
- FK composta `(movimentacao_origem_id, produto_id)` garantindo origem no mesmo produto diretamente no banco.
- Primeira linha de estoque criada com lock do produto + `ON CONFLICT DO NOTHING` + lock da linha de estoque.
- Histórico imutável por triggers de `UPDATE`, `DELETE` e `TRUNCATE`, e, quando possível, por permissões de banco.
- Inventário inicial registrado como movimentação `inventario`.
- Snapshot de nome (`String(150)`), SKU, descrição, quantidade, preço e subtotal nos itens de orçamento.
- Versionamento de orçamentos enviados em `orcamento_versoes`; criação somente como rascunho; cancelamento com motivo obrigatório.
- Desativação lógica auditada com usuário, data, motivo e histórico, incluindo veículos; dupla desativação/reativação retorna 409.
- Desativação de produto bloqueada com saldo positivo; desativação de referência bloqueada com produto ativo.
- Unicidade de veículos por índice único de expressão com `btrim` e `lower`, espelhado nos modelos SQLAlchemy para `alembic check`.
- Desativação de produto ou veículo desativa compatibilidades ativas na mesma transação.
- Frontend em `/app` sem `innerHTML` com dados dinâmicos, com middleware HTTP de CSP/`no-store`/`no-cache`, acessibilidade básica e sem handlers inline.
- Limites técnicos de quantidade, preço, itens por orçamento, motivo, fonte e observação para evitar estouro e abuso.

### 12.3 Decisões humanas — registro final

Registro consolidado em **2026-12-07** pelo proprietário. As decisões abaixo estão encerradas e substituem os defaults provisórios onde indicado. Apenas a **decisão 2** permanece aberta.

| # | Decisão | Alternativas possíveis | Impacto técnico ou operacional | Funcionalidades bloqueadas | Momento em que a decisão será necessária |
|---|---|---|---|---|---|
| 1 — **Encerrada (opção a)** | Preço mestre: custo, venda ou tabela | (a) Manter preço apenas informado no item do orçamento; (b) Campo `preco_venda` único em `produtos`; (c) Custo + venda com histórico de tabela de preço | Define se o preço do orçamento vem do produto ou é digitado; afeta modelo de `produtos`, histórico e relatórios | Preenchimento automático de preço; histórico de preço por produto; relatórios de margem | Antes de implementar precificação automática ou relatórios financeiros (não bloqueia o default provisório do orçamento na Etapa 8) |
| 2 — **Aberta** | Política de retenção dos dados (LGPD e Marco Civil) | (a) Retenção fixa (ex.: 5 anos fiscal/comercial) + expurgo/anonimização manual; (b) Prazos distintos por entidade (sessões vs movimentações/orçamentos) e registro de acesso se exposto à internet | Define prazo, expurgo, anonimização, guarda de acesso e base legal; afeta LGPD, Marco Civil e operação | Rotina de expurgo/anonimização; política de privacidade; declaração de conformidade e prontidão para produção pública | Antes de colocar o sistema em produção ou publicar em rede externa |
| 3 — **Encerrada (opção a)** | Natureza de `cliente_nome`: pessoa física ou jurídica | (a) Texto livre para identificação interna sem dados sensíveis; (b) Separação PF/PJ com CPF/CNPJ e validação específica | Define validação, campos adicionais, mascaramento, base legal e tratamento de dados pessoais | Validação formal PF/PJ; emissão documental identificada; adequação definitiva à LGPD | Antes de exigir CPF/CNPJ ou expandir cadastro de clientes |
| 4 — **Encerrada (opção a)** | Campos adicionais de fornecedores | (a) Manter apenas `nome` e desativação na `0003`; (b) Adicionar CNPJ, razão social, telefone, e-mail, endereço e condições comerciais | Define schema, validações, regras de unicidade de documento e escopo de dados pessoais/comerciais | CRUD definitivo de fornecedores; fluxo de compras e entrada por nota | Antes de evoluir `fornecedores` além do cadastro básico (Etapa 4 usa apenas `nome`) |
| 5 — **Encerrada (Opção A)** | Transições permitidas dos status de orçamento | Opção A escolhida: `rascunho -> enviado`, `enviado -> aprovado`, `enviado -> rascunho` com justificativa e nova versão, `rascunho/enviado -> cancelado` com motivo; `aprovado` e `cancelado` imutáveis | Máquina de estados, permissão `orcamento:gerenciar`, versionamento na devolução e histórico `status_alterado` | Implementação de `PATCH /api/orcamentos/{id}/status`; ações de transição no frontend; edição de orçamento `aprovado` | **Implementada e testada.** |
| 6 — **Encerrada (opção a)** | Operador pode revogar compatibilidades? | (a) Apenas `administrador` possui `compatibilidade:revogar` (padrão conservador atual); (b) Conceder `compatibilidade:revogar` também a `operador` | Define matriz de permissões (`0003` + `autorizacao.py`) e segregação de funções | Liberação de `compatibilidade:revogar` para `operador` na API e na UI | Antes da Etapa 3/7 (se desejado alterar o default conservador na `0003`) |
| 7 — **Encerrada (opção a)** | Necessidade futura de multi-tenancy/RLS | (a) Permanecer single-tenant (uma loja, autorização na aplicação); (b) Introduzir `tenant_id` em todas as tabelas e políticas RLS no PostgreSQL | Exige `tenant_id`, alteração de chaves/índices únicos, contexto de sessão no banco e políticas RLS em todas as tabelas | Qualquer modelo multi-loja; políticas RLS; testes de isolamento por tenant | Antes de qualquer decisão de atender múltiplas lojas na mesma base (idealmente antes de produção) |
| 8 — **Encerrada (opção a, com `ROUND_HALF_UP`)** | Moeda e precisão monetária dos orçamentos | (a) BRL fixo com `Numeric(12,2)` unitário e `Numeric(18,2)` subtotal e arredondamento `ROUND_HALF_UP`; (b) Suporte a múltiplas moedas ou mais casas decimais no unitário (ex.: 4 casas para peças unitárias) | Define precisão `Numeric`, regra de arredondamento, formatação e contrato JSON | Contrato financeiro definitivo de preço, subtotal e total; relatórios financeiros | Antes da Etapa 8 para evitar futura migration de alteração de precisão |
| 9 — **Encerrada (opção a)** | Relacionamento entre fornecedores e produtos | (a) Manter sem vínculo na `0003`; (b) Tabela N:N `produto_fornecedor` com código do fornecedor e último custo; (c) FK direta em `produtos` | Define modelagem N:N ou 1:N, histórico de fornecimento, preço por fornecedor e compras | Vínculo fornecedor ↔ produto; cotações; entrada de estoque vinculada a fornecedor | Antes de implementar compras/cotações ou entrada de estoque por fornecedor |
| 10 — **Encerrada (opção a)** | Atributos adicionais de identificação dos veículos | (a) Manter `marca`, `modelo`, `versao`, `ano_inicio`, `ano_fim`; (b) Incluir motorização, combustível, geração/plataforma e código FIPE | Define colunas, índice de unicidade `ux_veiculos_chave` e granularidade da compatibilidade | Schema definitivo de veículos; importação estruturada; filtros por motorização/FIPE | Antes da Etapa 3/7 se o cadastro inicial já exigir motorização/FIPE na unicidade |

**Registro das decisões encerradas:**

- **1 — Preço mestre:** manter o preço digitado e congelado no item do orçamento, sem preço mestre em `Produto`.
- **3 — Cliente:** manter `cliente_nome` como texto livre, sem CPF/CNPJ e sem cadastro formal de clientes nesta etapa.
- **4 — Fornecedores:** manter `nome` e controle de ativação, sem campos adicionais nesta etapa.
- **5 — Status de orçamento:** manter a Opção A já aprovada e implementada.
- **6 — Revogação de compatibilidade:** somente `administrador` pode revogar; `operador` permanece sem `compatibilidade:revogar`.
- **7 — Arquitetura:** adotar single-tenant, com uma loja por instalação/base de dados. Não implementar multi-tenancy nem RLS nesta etapa. Uma futura expansão deverá ser tratada como evolução arquitetural específica.
- **8 — Moeda e arredondamento:** adotar BRL, duas casas decimais e `ROUND_HALF_UP`. A aplicação deverá aplicar essa regra consistentemente em futuras alterações de cálculo. Nenhuma alteração de código foi feita nesta tarefa.
- **9 — Fornecedor ↔ produto:** não criar vínculo nesta etapa.
- **10 — Veículos:** manter os atributos atuais (`marca`, `modelo`, `versao`, `ano_inicio`, `ano_fim`).

**Decisão 2 — aberta:**

Manter aberta para definição jurídica e de negócio sobre retenção, bases legais e responsabilidades. Não implementar expurgo, exclusão ou anonimização automática. Não declarar conformidade jurídica sem validação adequada.

Efeitos do registro:
- decisão 1 encerrada: preço permanece digitado e congelado no item; preenchimento automático, histórico de preço e relatórios de margem continuam não implementados;
- decisão 3 encerrada: `cliente_nome` permanece texto livre; validação PF/PJ e cadastro formal não são implementados nesta etapa;
- decisão 4 encerrada: fornecedores permanecem com `nome` e controle de ativação; CNPJ, contato e endereço não são adicionados nesta etapa;
- decisão 5 encerrada: `PATCH /status` e a imutabilidade de aprovado seguem a Opção A implementada e testada;
- decisão 6 encerrada: somente `administrador` revoga compatibilidades;
- decisão 7 encerrada: modelo single-tenant; multi-tenancy e RLS não são implementados nesta etapa;
- decisão 8 encerrada: o contrato financeiro adota BRL, duas casas decimais e `ROUND_HALF_UP`; eventual ajuste de código para aplicar a regra explicitamente será feito em alteração futura autorizada;
- decisão 9 encerrada: não há vínculo fornecedor ↔ produto nesta etapa;
- decisão 10 encerrada: atributos atuais mantidos; ampliação e importação de veículos continuam não implementadas;
- decisão 2 aberta: continua bloqueando expurgo/anonimização, política de privacidade e declaração de conformidade.

---

## 13. Riscos conhecidos

- **Cluster local não verificado:** o estado do PostgreSQL em `127.0.0.1:55432` não foi testado nesta revisão; verificar somente na etapa de implementação.
- **Rollback destrutivo:** `downgrade` da `0003` com dados remove histórico; exige backup e não é procedimento de produção. O downgrade também precisa remover triggers, função, índices, FKs/checks aditivos e permissões na ordem de §4.5.
- **Teste estático de `test_produto_sql.py`:** `TestComparacaoEstaticaModeloMigration` compara `Produto` apenas contra `0001`; ao evoluir `Produto` na `0003`, esse teste precisará ser atualizado para consolidar `0001 + 0003`.
- **Paridade de `alembic check`:** índices funcionais/parciais (`ux_veiculos_chave`, `ix_veiculos_modelo`, `uq_compatibilidades_ativas`) precisam ser espelhados exatamente nos modelos SQLAlchemy para evitar falsos diffs no `alembic check`.
- **Concorrência na primeira movimentação:** se o lock do produto for omitido ou se não houver `ROLLBACK` externo em erro/conflito, duas transações podem tentar criar a linha de estoque ao mesmo tempo ou deixar linha órfã em `estoques`; a estratégia do §5.3.1 precisa ser implementada exatamente.
- **Idempotência obrigatória:** clientes precisam enviar `chave_operacao`; a ausência deve ser rejeitada com 422. Isso muda o contrato e exige frontend e integrações atualizados.
- **Replay com dados diferentes:** a comparação por hash precisa ser determinística; mudanças de normalização podem gerar falsos conflitos. A serialização canônica está definida em §5.3.2.
- **Chave global:** a unicidade global de `chave_operacao` impede reutilização em outro produto, mas exige que o cliente gere chaves realmente únicas; colisão acidental retorna 409.
- **TRUNCATE:** trigger de linha não protege contra `TRUNCATE`; a proteção depende do trigger `BEFORE TRUNCATE` e dos grants. Testar os dois caminhos.
- **Histórico de veículos:** a tabela nova precisa participar dos triggers, do downgrade e dos testes; esquecê-la deixa desativações de veículo sem trilha.
- **Desativação de referência:** bloquear com produto ativo pode exigir reorganização operacional; a mensagem de erro deve indicar os produtos vinculados sem expor dados desnecessários.
- **Estouro numérico:** os limites de quantidade e preço são técnicos e provisórios; se a decisão 8 for revista, o schema e os testes precisam ser revistos.
- **Duplicidade de item:** permitir duas linhas do mesmo produto pode gerar totais repetidos por escolha do operador; não há consolidação automática.
- **Código de barras duplicado:** o banco não impõe unicidade e a consulta exata retorna o menor ID; isso é limitação preexistente, não resolvida nesta fase.
- **Permissões em dois lugares:** o seed SQL e o mapa em memória podem divergir; teste de paridade é obrigatório.
- **Limitador em memória:** não serve para múltiplas instâncias; a chave `login|IP` permite variar o login, não descarta chaves antigas inativas e depende de configuração de proxy confiável em produção. Ver §8.4.
- **Contagem de testes histórica:** números anteriores não provam execução atual. Nenhum teste foi executado nesta revisão.
- **Documentação desatualizada:** trecho de `INSTRUCOES.md` sobre revisão `0001` precisa de correção futura, sem alterar `INSTRUCOES.md` nesta etapa.
- **Ambiente de teste:** suíte destrutiva exige opt-in explícito e restauração do schema.
- **Preço sem regra de negócio:** decisão 1 encerrada mantendo o preço digitado e congelado no item; não há preenchimento automático nem relatório de margem nesta etapa.
- **Edição de orçamento aprovado:** permitir alteração irrestrita destruiria a confiança no documento comercial; a proteção segue a decisão 5 (Opção A).
- **Criação de orçamento:** aceitar somente `rascunho` evita nascer aprovado; o fluxo completo segue a decisão 5 (Opção A), já implementada.
- **Versionamento em JSONB:** aumenta armazenamento e exige cuidado com tamanho e índices; não substitui os itens normalizados.
- **Triggers e permissões:** exigem role administrativa e podem complicar testes; a ausência de trigger deixa o histórico vulnerável a `UPDATE`/`DELETE`/`TRUNCATE`.
- **CSP e headers em `StaticFiles`:** scripts, estilos ou handlers inline quebrariam a política; `StaticFiles` exige middleware HTTP em `main.py` para emitir CSP e `Cache-Control`.
- **Índice de expressão:** `lower(btrim(...))` e `COALESCE` precisam corresponder exatamente à normalização do serviço; divergência gera duplicidade lógica.
- **Moeda e precisão:** `Numeric(12,2)` do preço e `Numeric(18,2)` do subtotal são provisórios; arredondamento e moeda não foram decididos.
- **Retenção, LGPD e Marco Civil:** sem política definida, não há base para expurgo nem declaração de conformidade.
- **CSRF/CORS:** a ausência de cookie torna CSRF não aplicável hoje; introduzir cookie ou CORS amplo muda a avaliação.
- **Dependências:** versões não fixadas em `requirements.txt`; a implantação deve fixar e auditar versões, com autorização.
- **Tamanho de requisição:** limite de corpo depende do proxy/servidor e não está definido nesta etapa.

---

## 14. Critérios globais de aceitação

A implementação futura só poderá ser considerada concluída quando:

1. `alembic upgrade head` aplicar `0001`, `0002` e `0003` em banco isolado.
2. O `downgrade` for testado apenas em banco isolado e descartável, com identificação prévia do banco, e nunca for apresentado como recuperação normal de produção. O downgrade deve remover triggers, função, índices, permissões, tabelas, FKs/checks aditivos e colunas na ordem de §4.5.
3. `alembic check` não apontar divergência entre modelos e migrations (incluindo índices funcionais/parciais).
4. O índice único de expressão `ux_veiculos_chave` existir com `btrim`/`lower` e impedir duplicidade lógica.
5. Duas primeiras movimentações simultâneas no mesmo produto produzirem saldo correto e histórico coerente, com a ordem de locks produto → estoque.
6. `chave_operacao` for obrigatória e **globalmente única**; mesma chave e mesmos dados devolverem o resultado original; mesma chave com dados diferentes retornar 409; requisições simultâneas com a mesma chave efetivarem apenas uma operação e executarem `ROLLBACK` externo em caso de conflito/replay sem deixar linha órfã em `estoques`.
7. A conferência de saldo reconstruir o saldo pela soma dos deltas e pela cadeia, detectando divergência sem corrigi-la automaticamente.
8. `UPDATE`, `DELETE` e `TRUNCATE` forem bloqueados nas tabelas históricas, inclusive `veiculo_historico`.
9. O inventário inicial for registrado como movimentação identificada, com quantidade conferida, motivo, data e usuário; contagem zero também deixar trilha.
10. Orçamentos preservarem `produto_nome` (`String(150)`), `produto_sku`, `descricao`, `quantidade`, `preco_unitario` e `subtotal`; versões anteriores `v` de enviados/aprovados forem imutáveis antes de incrementar para `v + 1`.
11. Nenhuma rota de orçamento alterar `estoques` ou `movimentacoes_estoque`.
12. Compatibilidades só existirem com confirmação, fonte e usuário; inativos não aparecerem como válidos; reativação criar novo vínculo com nova confirmação.
13. Produto com saldo positivo não puder ser desativado sem ajuste controlado.
14. Desativações de produto, veículo, referência e compatibilidade registrarem usuário, data, motivo (`3–500` chars) e histórico; dupla desativação ou dupla reativação retornar 409 sem sobrescrever auditoria.
15. A desativação de categoria, marca ou fabricante for bloqueada com 409 enquanto houver produto ativo vinculado.
16. `POST /api/orcamentos` aceitar somente `rascunho` com `1 <= len(itens) <= 200`; `PATCH /status` implementar a Opção A (decisão nº 5) com matriz de transições, justificativa na devolução, versão e histórico; `DELETE /api/orcamentos/{id}` exigir motivo e rejeitar estados finais.
17. Quantidade, preço e subtotal respeitarem as faixas documentadas, com cálculo em `Decimal`, `Numeric(18,2)` e retorno 422 em caso de estouro.
18. O frontend em `/app` não usar CDN, script inline, handler inline, `innerHTML` com dados dinâmicos nem persistir token; `GET /` continuar retornando o JSON atual.
19. Middleware HTTP entregar CSP, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Cache-Control: no-store` em `/api/*` e `no-cache` em `/app/*`.
20. A suíte completa (incluindo evolução de `test_produto_sql.py` para `0001 + 0003`) for executada com e sem opt-in, com contagem real registrada.
21. O banco isolado for restaurado após testes destrutivos.
22. Todos os routers novos retornarem 401/403 adequadamente, e erros 422 mantiverem `{"type","loc","msg"}` sem vazar entrada em `ValueError`.
23. A matriz de permissões do seed SQL e o mapa `PERMISSOES_POR_PAPEL` produzirem o mesmo resultado; operador não revogar compatibilidade nem acessar conferência de estoque.
24. CORS permanecer desabilitado por padrão; CSRF for tratado como não aplicável apenas enquanto não houver cookie de sessão; `Vary: Authorization` constar quando cabível.
25. `git diff --check` e validação sintática de arquivos Python passarem.
26. Backups e arquivos alterados forem listados.
27. A matriz de rastreabilidade de §9.5 estiver atualizada e sem requisito órfão.
28. Nenhum commit, push, deploy ou publicação tiver sido feito.

---

## 15. Entrega final desta etapa

- **Documento revisado:** `docs/superpowers/specs/2026-12-02-macchina-engine-conclusao-design.md`.
- **Backup pré-auditoria v4:** `C:\Users\Lenovo Inc\AppData\Local\Temp\macchina-design-auditoria2-20261202-124120.md`, com 119.149 bytes e SHA-256 `6BBAD79A2D8322FAFF2D2D388CB35BA51D0E4A693975DF55804849E277C357D5`; a cópia foi lida após a gravação para confirmar a integridade.
- **Manifesto anterior:** `C:\Users\Lenovo Inc\AppData\Local\Temp\macchina-manifest-antes-20261202-124120.txt`, com 4.023 arquivos, excluindo `.git`, para comparação após a auditoria.
- **Backups anteriores preservados:** `C:\Users\Lenovo Inc\AppData\Local\Temp\macchina-design-auditoria-20261202-121239.md`, `C:\Users\Lenovo Inc\AppData\Local\Temp\macchina-design-revisao-20261202-120001.md` e `C:\Users\Lenovo Inc\AppData\Local\Temp\macchina-design-backup-20261202-113602.md`.
- **Correções realizadas:** 21 problemas na v3 (§2.6) + 12 problemas adicionais na v4 (§2.7), com detalhamento nas seções afetadas.
- **Segunda leitura independente:** registrada em §2.8.
- **Decisões humanas:** 10 itens em §12.3 na etapa de design; o registro final de 2026-12-07 encerrou 9 e manteve a decisão 2 aberta.
- **Testes especificados:** §9.1 a §9.5; nenhum foi executado nesta auditoria documental. As contagens históricas não são evidência atual.
- **Validação documental de encerramento:** conferência de UTF-8, estrutura Markdown, cabeçalhos e referências internas, comparação do manifesto SHA-256, revisão de `git status --short` e do diff para confirmar que somente este documento foi alterado no projeto.
- **Código alterado:** nenhum.
- **Banco alterado:** nenhum.
- **Migration criada ou executada:** nenhuma.
- **Dependência instalada/removida/atualizada no projeto:** nenhuma.
- **Autenticação/autorização/configuração funcional alterada:** nenhuma.
- **`INSTRUCOES.md` alterado nesta etapa:** não.
- **Testes executados nesta etapa:** nenhum.
- **Commit, push ou deploy:** não.

**STATUS HISTÓRICO (2026-12-02): AUDITORIA INTEGRAL CONCLUÍDA, DESIGN AGUARDANDO APROVAÇÃO HUMANA.**

> Nota de 2026-12-04: este status descreve a etapa de design. A implementação posterior já ocorreu no working tree (frontend, migration `0003_operacoes.py` e módulos de referências, estoque, veículos, compatibilidade e orçamentos) e foi auditada em 2026-12-04. As afirmações acima permanecem como registro histórico daquela etapa e não descrevem o estado atual.

À época, a aprovação não era automática: a implementação só deveria começar após autorização humana separada e depois das decisões pendentes aplicáveis.
