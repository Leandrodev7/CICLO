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

## Estado atual (ETAPA 3 + identidade + expansão operacional)
- Correções e 27 testes da Etapa 1 preservados.
- API local com `GET /`, `GET /api/health`, `POST /api/produtos/`, `GET /api/produtos/`, `GET /api/produtos/sku/{sku}`, `GET /api/produtos/codigo-barras/{codigo_barras}` e `GET /api/produtos/{produto_id}`.
- Expansão operacional implementada: referências (`/api/{entidade}`), estoque (`/api/estoque`), veículos (`/api/veiculos`), compatibilidade (`/api/compatibilidade`), orçamentos (`/api/orcamentos`) e usuários (`/api/usuarios`).
- Frontend estático em HTML, CSS e JavaScript servido em `/app` a partir do diretório `frontend/`.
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
- Tabelas iniciais implementadas: `categorias`, `marcas`, `fabricantes` e `produtos`, com foreign keys, `UNIQUE(sku)`, checks e índices.
- Migrations implementadas: `0001_cria_tabelas.py` a `0006_troca_senha_obrigatoria.py`; `alembic upgrade head` leva o banco à revisão `0006`.
- Consultas disponíveis: listagem com filtros combináveis por SKU, código de barras, nome, categoria, marca e fabricante.
- A pesquisa por nome usa `casefold()` em memória e `ILIKE` no SQL; a equivalência é garantida para ASCII/português e pode diferir em outros idiomas.
- Em caso de códigos de barras repetidos, a consulta exata retorna o registro de menor ID.
- `itens` e `total` são lidos em duas consultas; sob escrita concorrente podem refletir instantes ligeiramente diferentes.
- Paginação com `limit` (padrão 20, de 1 a 100) e `offset` (padrão 0); `total` considera os filtros, mas não a paginação.
- Ordenação permitida somente por `id`, `sku`, `nome`, `criado_em` e `atualizado_em`, nas direções `asc` e `desc`, com desempate por ID.
- Consultas inexistentes respondem HTTP 404; parâmetros inválidos respondem HTTP 422 padronizado, sem expor valores recebidos.
- Suíte de testes executada em 2026-12-04 (`Ran 307 tests` / `OK (skipped=54)`): 307 executados, 253 aprovados e 54 ignorados na suíte padrão (os ignorados são os testes SQL que exigem opt-in e banco isolado); com `MACCHINA_TESTES_BANCO=1` e URL de teste, 307 executados, 307 aprovados e 0 ignorados. Evidências registradas na auditoria de 2026-12-04. Nenhum número deve ser declarado sem executar a suíte no ambiente correspondente.
- Última execução em 2026-12-10 (`Ran 371 tests` / `OK (skipped=70)`): 371 executados, 301 aprovados e 70 ignorados na suíte padrão, inclusive em cópia sem `backend/.env` (cenário do GitHub Actions); com `MACCHINA_TESTES_BANCO=1` e URL de teste, contra um cluster PostgreSQL 18.7 descartável em `127.0.0.1:55432` migrado até `0006`, 371 executados, 371 aprovados e 0 ignorados. A suíte remove as tabelas do banco de teste ao final, como descrito abaixo; o cluster descartável foi encerrado e removido após a execução, sem usar a porta `5432`. A segunda execução do workflow do GitHub Actions (Python 3.13) foi aprovada sobre o commit `5f8ba64`.
- Identidade implementada com Argon2id (`argon2-cffi`), sessões opacas armazenadas apenas como hash SHA-256 no banco e revogação em logout/desativação.
- Todas as rotas de negócio exigem token Bearer e permissão verificada no backend.
- Não existe cadastro público nem usuário/senha padrão. O primeiro administrador é criado por comando local.

## Identidade, autenticação e permissões
- Tabelas: `papeis`, `permissoes`, `papel_permissao`, `usuarios` e `sessoes`, criadas pela migration `0002_identidade.py`.
- Papéis e permissões (17 no total, criadas por `0002` e `0003`):
  - `administrador`: todas as 17 permissões (`produto:ler/criar/atualizar/excluir`, `referencia:ler/gerenciar`, `estoque:ler/movimentar/conferir`, `veiculo:ler/gerenciar`, `compatibilidade:ler/confirmar/revogar`, `orcamento:ler/gerenciar`, `usuario:gerenciar`).
  - `operador`: `produto:ler`, `produto:criar`, `produto:atualizar`, `referencia:ler`, `estoque:ler`, `estoque:movimentar`, `veiculo:ler`, `compatibilidade:ler`, `compatibilidade:confirmar`, `orcamento:ler`, `orcamento:gerenciar`.
- A atribuição de permissões ocorre por papel no banco; a API nunca aceita uma lista de permissões enviada pelo cliente.
- Endpoints públicos: `GET /`, `GET /api/health` e `POST /api/auth/login`; o frontend estático é servido em `/app`.
- Endpoints protegidos: `POST /api/auth/logout`, `GET /api/auth/me` e todas as rotas de `/api/produtos/`, `/api/usuarios/`, `/api/{entidade}`, `/api/estoque/`, `/api/veiculos/`, `/api/compatibilidade/` e `/api/orcamentos/`.
- Login inválido, senha inválida e usuário inativo retornam a mesma resposta `401`. Tentativas abusivas retornam `429`.
- Tokens expiram em 30 minutos, não são registrados em log e são gravados no banco somente como hash.
- Tentativas de login são limitadas a 5 por chave login+origem em 15 minutos; a migration `0005` persiste somente o hash da chave e a API serializa contagem/registro com advisory lock transacional do PostgreSQL, inclusive entre processos.
- Usuário desativado não consegue login nem usar sessão já existente; a desativação revoga as sessões do usuário.
- Último administrador ativo não pode ser desativado nem rebaixado pela API.
- Troca de senha obrigatória: usuários criados pela API de usuários recebem `deve_trocar_senha=True` e, até definir nova senha em `POST /api/auth/trocar-senha`, as demais rotas respondem `403 password_change_required`. `definir_senha` limpa a flag e revoga as sessões; a troca emite novo token. A coluna foi adicionada pela migration `0006_troca_senha_obrigatoria.py` (aditiva, default `false`).

### Primeiro administrador
Dentro de `backend/`, com o banco já migrado:

```bash
python -m app.cli criar-admin --login administrador
```

A senha é solicitada duas vezes, nunca recebida como argumento e nunca exibida. Se já existir administrador, o comando recusa a criação.

### Recuperação administrativa
```bash
python -m app.cli recuperar-admin --login administrador
```

O comando existe apenas para um login que já possui o papel `administrador`. Ele define uma nova senha, reativa o usuário e revoga todas as sessões anteriores. Não há recuperação por rota pública.

### Decisões técnicas
- Argon2id foi escolhido pelo algoritmo moderno e resistente a GPU; a implementação usa biblioteca mantida, sem criptografia própria.
- Sessões opacas com hash no banco evitam segredo JWT fixo e permitem revogação imediata; não há chave de assinatura no projeto.
- RLS/multi-tenancy não foi implementado: o modelo atual é de uma única loja, sem identificador de tenant nas entidades. Autorização é feita no servidor por permissões; RLS só faria sentido com separação real de dados por tenant.

## Banco local: procedimento
1. PostgreSQL local instalado e em execução, com autorização explícita (concluído na Etapa 2).
2. Dependências declaradas em `backend/requirements.txt` instaladas.
3. Copiar `backend/.env.example` para `backend/.env`.
4. Preencher `POSTGRES_HOST`, `POSTGRES_PORT`, `POSTGRES_DB`, `POSTGRES_USER` e `POSTGRES_PASSWORD`, ou informar `DATABASE_URL`.
5. Criar o banco local `macchina_engine` (nome alterável em `.env`).
6. Executar, dentro de `backend/`: `alembic upgrade head` (aplica `0001` a `0006`, incluindo unicidade de código de barras, tentativas de login compartilhadas entre processos e a flag de troca de senha obrigatória).
7. Criar o primeiro administrador com `python -m app.cli criar-admin --login <login>`.
8. Para os testes de integração destrutivos, definir **no ambiente** (não no `.env`) `MACCHINA_TESTES_BANCO=1` e `MACCHINA_TEST_DATABASE_URL` apontando para `localhost`, `macchina_engine_teste` e a role `macchina_teste`. Sem as duas variáveis, os testes com `create_all()`/`drop_all()` são ignorados de propósito.
9. Executar: `python -B -m unittest discover -s tests -p "test_*.py"`.
10. A contagem de ignorados depende do ambiente: sem o opt-in acima, **70 testes de integração** são ignorados; com ele, a identidade real do banco é validada antes de qualquer escrita. Nenhum número de aprovados deve ser declarado sem executar a suíte naquele ambiente.
11. O opt-in é lido de um snapshot do ambiente capturado antes de `load_dotenv()`; variáveis colocadas no `.env` não habilitam os testes destrutivos.
12. Após a suíte destrutiva, as tabelas são removidas, mas `alembic_version` permanece em `head`; um `upgrade head` sozinho não recria o schema. Para restaurar **somente o banco isolado**, execute no PostgreSQL local: `DROP SCHEMA public CASCADE; CREATE SCHEMA public; ALTER SCHEMA public OWNER TO macchina_teste;` e, em seguida, `alembic upgrade head`.

## Limitações conhecidas
- A comparação estática automatizada cobre o modelo `Produto` contra as migrations `0001`, `0003` e `0004` (tipos, nulabilidade, defaults, constraints e índices); ela não representa todas as tabelas. A verificação completa do schema depende de `alembic check` contra um PostgreSQL de teste migrado até `0006`.
- `onupdate=func.now()` em `atualizado_em` é comportamento ORM do SQLAlchemy: não gera `ON UPDATE` no DDL e, portanto, não exige alteração de migration. O `server_default=func.now()` está presente na migration `0001`.
- O bloqueio de tentativas é compartilhado pelo PostgreSQL e serializado por chave. A limpeza física de hashes expirados é oportunista (na próxima falha de login); o contador deixa de considerá-los após 15 minutos, mas não há job de expurgo com prazo físico garantido.
- Não há renovação automática de token: após 30 minutos é necessário novo login.
- Não há RLS/multi-tenancy; a decisão está documentada acima.

## Expansão operacional implementada
- Referências: CRUD de `categorias`, `marcas`, `fabricantes` e `fornecedores` em `/api/{entidade}`, com desativação/reativação e histórico.
- Produtos: criação e consulta já existentes, acrescidas de atualização, exclusão por desativação auditada, reativação e histórico.
- Estoque: saldo por produto, movimentações com operação e motivo, conferência e resumo, com idempotência e bloqueio `FOR UPDATE`.
- Veículos: CRUD, desativação/reativação e histórico.
- Compatibilidade veicular: confirmação e revogação com histórico, sem presunção de compatibilidade.
- Orçamentos: criação em rascunho, itens, versões imutáveis, transições de status, histórico e exclusão; orçamentos não reduzem o estoque.
- Frontend: `frontend/index.html`, `frontend/styles.css` e `frontend/app.js`, servido em `/app`, com token mantido apenas em memória.
- Documentação: design técnico em `docs/superpowers/specs/2026-12-02-macchina-engine-conclusao-design.md`.
- Migration `0003_operacoes.py`: 13 tabelas novas, 14 triggers append-only (bloqueio de UPDATE/DELETE/TRUNCATE nos históricos) e ampliação das permissões.
- Migration `0004_unicidade_codigo_barras.py`: índice único parcial para códigos de barras não vazios; falha com mensagem explícita se houver duplicidade existente.
- Migration `0005_tentativas_login.py`: armazenamento de hashes de chave e instantes de falha para limitar tentativas entre processos.
- Migration `0006_troca_senha_obrigatoria.py`: adiciona a coluna `deve_trocar_senha` (boolean, NOT NULL, default `false`) em `usuarios`, base da troca de senha obrigatória no primeiro acesso. Migration aditiva, sem recriação de dados.
- Runbook de produção em `docs/runbook-producao.md` (migrations, backup/rollback, health checks, HTTPS/HSTS, proxy, DNS/Cloudflare, smoke tests e pendências do proprietário).

## Ambiente e pendências
- PostgreSQL local: instalado, com `macchina_engine` para a aplicação e `macchina_engine_teste` para os testes.
- Migrações: `0001_cria_tabelas.py` a `0006_troca_senha_obrigatoria.py`; `alembic upgrade head` leva o schema à revisão `0006`.
- Autenticação e autorização: implementadas; primeiro administrador criado somente por CLI local.
- Atualização e exclusão de produtos, estoque, orçamentos e compatibilidade veicular: implementados e cobertos por testes; a suíte padrão registra **371 executados, 301 aprovados e 70 ignorados** e, com opt-in de banco, **371 executados, 371 aprovados e 0 ignorados**.

## Orientação para ferramentas de IA
- Usar modo de análise para diagnósticos; alterações somente em etapas autorizadas.
- Não editar, criar ou excluir arquivos sem autorização.
- Apresentar diagnósticos com caminhos dos arquivos.
- Explicar problemas e sugerir soluções.
- Não afirmar que algo foi testado sem executar o teste.
- Não modificar a arquitetura por iniciativa própria.

## Licença
- Decisão do proprietário em 2026-12-10: repositório público **sem arquivo `LICENSE`**, com direitos autorais reservados.
- Leitura e avaliação técnica são permitidas; cópia, modificação, redistribuição e uso comercial dependem de autorização expressa do autor.
- Não criar `LICENSE` nem adotar MIT, Apache, GPL ou outra licença sem nova decisão explícita do proprietário.
