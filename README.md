# MACCHINA ENGINE

Sistema de gestão de estoque e operações para uma loja de autopeças de médio porte.
Backend em **Python/FastAPI**, banco **PostgreSQL**, frontend estático em **HTML, CSS e JavaScript**.

O projeto foi construído para resolver um problema real de operação: controlar catálogo de peças,
saldo de estoque, compatibilidade veicular confirmada e orçamentos, com histórico auditável e
permissões verificadas no servidor.

> **Estado:** funcional e testado localmente. Ainda **não** foi publicado em produção nem validado
> por auditoria externa. Este repositório é público para avaliação técnica; não é um serviço em operação.

---

## Sumário

- [O que o sistema faz](#o-que-o-sistema-faz)
- [Funcionalidades](#funcionalidades)
- [Tecnologias](#tecnologias)
- [Arquitetura](#arquitetura)
- [Modelo de dados](#modelo-de-dados)
- [Estrutura de diretórios](#estrutura-de-diretórios)
- [Requisitos](#requisitos)
- [Instalação](#instalação)
- [Configuração do ambiente](#configuração-do-ambiente)
- [Banco de dados e migrações](#banco-de-dados-e-migrações)
- [Primeiro administrador](#primeiro-administrador)
- [Execução](#execução)
- [Testes](#testes)
- [API](#api)
- [Usuários e permissões](#usuários-e-permissões)
- [Segurança](#segurança)
- [Limitações conhecidas](#limitações-conhecidas)
- [Estado real do projeto](#estado-real-do-projeto)
- [Documentação](#documentação)
- [Licença](#licença)

---

## O que o sistema faz

O MACCHINA ENGINE centraliza a operação de uma loja de autopeças em um único sistema:

- Cadastro de produtos com SKU único, código de barras opcional, categoria, marca e fabricante.
- Controle de estoque com saldo por produto, movimentações auditáveis e conferência.
- Cadastro de veículos e de compatibilidades **confirmadas manualmente** (o sistema não inventa compatibilidade).
- Orçamentos versionados, com itens e histórico, que **não reduzem o estoque**.
- Usuários com dois papéis (`administrador` e `operador`) e permissões verificadas no backend.
- Históricos protegidos contra `UPDATE`, `DELETE` e `TRUNCATE` no próprio banco.

O sistema é de **loja única**. Não há multi-tenancy, não há integração com marketplace, não há IA.

## Funcionalidades

### Catálogo e referências
- CRUD de produtos, com desativação lógica, reativação e histórico.
- SKU obrigatório, normalizado em maiúsculas, de 3 a 40 caracteres (`A-Z`, `0-9`, `-`).
- Código de barras opcional, com índice único parcial para valores não vazios.
- CRUD de categorias, marcas, fabricantes e fornecedores, com histórico de alterações.

### Estoque
- Saldo por produto, com movimentações de entrada, saída, ajuste e inventário.
- Toda movimentação exige **operação e motivo** e registra o usuário responsável.
- Chave de idempotência global: repetir a mesma operação devolve o resultado anterior; reutilizar a
  chave com dados diferentes retorna conflito.
- Inventário só é aceito como primeira movimentação do produto.
- Conferência de saldo e resumo de estoque.
- Bloqueio `FOR UPDATE` por produto para preservar a integridade sob concorrência.

### Veículos e compatibilidade
- CRUD de veículos com histórico e desativação lógica.
- Compatibilidade entre produto e veículo **confirmada explicitamente**, com revogação e histórico.
- Nenhuma compatibilidade é inferida automaticamente.

### Orçamentos
- Criação em rascunho, itens com preço e quantidade, versões imutáveis e transições de status.
- Histórico de alterações e exclusão lógica.
- Orçamento **não** movimenta estoque.

### Identidade e acesso
- Login por usuário ou e-mail, com senha em Argon2id.
- Sessões opacas com hash no banco, expiração de 30 minutos e revogação.
- Troca obrigatória de senha no primeiro acesso de usuários criados pela API.
- Limite de tentativas de login persistido no PostgreSQL.
- Proteção contra remoção do último administrador ativo.

### Frontend
- Interface estática servida pelo próprio backend em `/app`.
- Token mantido apenas em memória (sem `localStorage`/`sessionStorage`).
- Renderização de dados com `createElement` + `textContent` (sem `innerHTML` com dados do usuário).
- Sem dependências de CDN, sem scripts inline, compatível com a CSP aplicada pela API.

## Tecnologias

| Camada | Tecnologia |
|---|---|
| Linguagem | Python 3.13 |
| API | FastAPI 0.165.0 |
| Servidor | Uvicorn 0.55.0 |
| ORM | SQLAlchemy 2.1.9 |
| Migrações | Alembic 1.20.1 |
| Banco | PostgreSQL 18 (driver `psycopg` 3.3.9) |
| Senhas | `argon2-cffi` 25.1.0 (Argon2id) |
| Frontend | HTML, CSS e JavaScript puro (sem build) |
| Testes | `unittest` (biblioteca padrão) |

As versões estão fixadas em `backend/requirements.txt`. O arquivo `backend/requirements-linux.lock`
traz um lock com hashes para instalação em Linux/container.

## Arquitetura

Monólito em camadas, sem microsserviços. O frontend é estático e consome a mesma origem da API.

```
navegador
   │  HTTP (same-origin)
   ▼
FastAPI  ──  middlewares (CSP, headers, cache)  ──  /app (arquivos estáticos)
   │
   ├── api/          rotas HTTP, autenticação, autorização e códigos de status
   ├── schemas/      validação de entrada e formato de saída (Pydantic)
   ├── services/     regras de domínio (SKU, senha, autorização, cálculo)
   ├── repositories/ acesso a dados (SQLAlchemy)
   ├── models/       mapeamento das tabelas
   └── db/           engine e sessão
   │
   ▼
PostgreSQL
   ├── constraints, índices e foreign keys
   ├── triggers append-only nos históricos
   └── advisory locks para limites de login
```

Decisões relevantes:

- **Histórico imutável no banco**: triggers `BEFORE UPDATE/DELETE` e `BEFORE TRUNCATE` impedem
  alteração dos históricos mesmo por código com acesso de escrita.
- **Concorrência**: operações de estoque, produto, veículo, referência e orçamento usam
  `SELECT ... FOR UPDATE` para serializar alterações por registro.
- **Idempotência**: a chave de operação é única globalmente e o hash dos dados detecta reutilização
  indevida.
- **Rate limit entre processos**: as tentativas de login ficam no PostgreSQL e a decisão é
  serializada por `pg_advisory_xact_lock`.
- **Sessão opaca**: o token não carrega dados e só existe como hash SHA-256 no banco, o que permite
  revogação imediata sem segredo de assinatura.

## Modelo de dados

- **23 tabelas de domínio** criadas pelas migrations `0001`–`0006`, mais `alembic_version` (24 no total).
- **14 triggers append-only** (7 tabelas históricas × bloqueio de alteração + bloqueio de `TRUNCATE`).
- **17 permissões** em 2 papéis.
- Constraints de domínio com `CHECK`, índices únicos parciais e foreign keys com `RESTRICT` onde a
  exclusão física não é permitida.

Principais grupos de tabelas:

| Grupo | Tabelas |
|---|---|
| Catálogo | `produtos`, `categorias`, `marcas`, `fabricantes`, `fornecedores` |
| Estoque | `estoques`, `movimentacoes_estoque` |
| Veículos | `veiculos`, `compatibilidades` |
| Orçamentos | `orcamentos`, `orcamento_itens`, `orcamento_versoes` |
| Identidade | `usuarios`, `papeis`, `permissoes`, `papel_permissao`, `sessoes`, `tentativas_login` |
| Históricos | `produto_historico`, `referencia_historico`, `veiculo_historico`, `compatibilidade_historico`, `orcamento_historico` |

## Estrutura de diretórios

```
.
├── backend/
│   ├── app/
│   │   ├── api/            rotas e dependências HTTP
│   │   ├── db/             engine e sessão SQLAlchemy
│   │   ├── models/         modelos das tabelas
│   │   ├── repositories/   consultas e transações
│   │   ├── schemas/        validação Pydantic
│   │   ├── services/       regras de domínio
│   │   ├── catalogo_demo.py
│   │   ├── cli.py          bootstrap/recuperação de administrador
│   │   ├── config.py       leitura de ambiente
│   │   └── main.py         aplicação FastAPI e headers
│   ├── migrations/         migrations Alembic (0001–0006)
│   ├── tests/              suíte de testes
│   ├── .env.example
│   ├── alembic.ini
│   ├── requirements.txt
│   ├── requirements-linux.lock
│   ├── bootstrap_admin_local.ps1
│   ├── run_local.ps1
│   └── seed_catalogo_demo_local.ps1
├── docs/
│   ├── catalogo-demonstracao.md
│   ├── runbook-producao.md
│   └── superpowers/specs/  design técnico histórico
├── frontend/
│   ├── index.html
│   ├── styles.css
│   └── app.js
├── Dockerfile
├── INSTRUCOES.md           regras de trabalho do projeto
└── README.md
```

## Requisitos

- Python **3.13**.
- PostgreSQL **18** (versões anteriores provavelmente funcionam, mas não foram validadas).
- Git.
- Windows, Linux ou macOS. Os scripts `.ps1` são específicos de Windows; os comandos Python são
  multiplataforma.

## Instalação

### 1. Clonar e criar o ambiente virtual

```bash
git clone https://github.com/Leandrodev7/MACCHINA-ENGINE.git
cd MACCHINA-ENGINE

python -m venv .venv
```

Ative o ambiente:

```powershell
# Windows (PowerShell)
.venv\Scripts\Activate.ps1
```

```bash
# Linux / macOS
source .venv/bin/activate
```

### 2. Instalar dependências

```bash
python -m pip install --upgrade pip
python -m pip install -r backend/requirements.txt
```

> Em Linux/container, `backend/requirements-linux.lock` permite instalação reproduzível com hashes:
> `python -m pip install --require-hashes --only-binary=:all: -r backend/requirements-linux.lock`.
> Esse lock contém pacotes exclusivos de Linux (por exemplo `uvloop`) e não instala no Windows.

## Configuração do ambiente

Copie o modelo e preencha os valores no seu ambiente:

```powershell
# Windows
Copy-Item backend\.env.example backend\.env
```

```bash
# Linux / macOS
cp backend/.env.example backend/.env
```

Variáveis aceitas:

| Variável | Obrigatória | Descrição |
|---|---:|---|
| `DATABASE_URL` | uma das duas formas | URL completa, ex.: `postgresql+psycopg://usuario:senha@host:5432/banco` |
| `POSTGRES_HOST` | uma das duas formas | Host do banco |
| `POSTGRES_PORT` | não | Porta (padrão `5432`) |
| `POSTGRES_DB` | uma das duas formas | Nome do banco |
| `POSTGRES_USER` | uma das duas formas | Usuário |
| `POSTGRES_PASSWORD` | não | Senha (recomendado usar `DATABASE_URL` ou variável de ambiente do sistema) |
| `MACCHINA_TESTES_BANCO` | só para testes destrutivos | `1` habilita a suíte PostgreSQL |
| `MACCHINA_TEST_DATABASE_URL` | só para testes destrutivos | URL do banco **isolado** de teste |

`DATABASE_URL` tem prioridade sobre as variáveis `POSTGRES_*`.

> **Nunca comite o `backend/.env`.** Ele está no `.gitignore`. O arquivo versionado é apenas
> `backend/.env.example`, com valores fictícios.

### Variáveis dos scripts locais (Windows)

Os scripts `run_local.ps1`, `bootstrap_admin_local.ps1` e `seed_catalogo_demo_local.ps1` usam
`MACCHINA_LOCAL_DATABASE_URL` e o `pgpass.conf` do perfil do usuário. Eles apontam **fixamente** para
`127.0.0.1:55432`, banco `macchina_engine_teste` e role `macchina_teste`. São utilitários de
desenvolvimento local, não de produção.

## Banco de dados e migrações

### 1. Criar banco e role da aplicação

Exemplo (ajuste nomes e senha):

```sql
CREATE ROLE macchina LOGIN PASSWORD '<senha-forte>';
CREATE DATABASE macchina_engine OWNER macchina;
```

### 2. Aplicar as migrations

Com `DATABASE_URL` configurada:

```bash
cd backend
alembic upgrade head
alembic current
```

O `alembic current` deve mostrar a revisão `0006`.

Sequência aplicada:

```
0001_cria_tabelas
0002_identidade
0003_operacoes
0004_unicidade_codigo_barras
0005_tentativas_login
0006_troca_senha_obrigatoria
```

Para verificar divergências entre modelos e banco:

```bash
alembic check
```

## Primeiro administrador

Não existe cadastro público nem usuário/senha padrão. O primeiro administrador é criado por CLI:

```bash
cd backend
python -m app.cli criar-admin --login <login-ou-email>
```

A senha é solicitada duas vezes, não aparece na tela e não é aceita como argumento.

Regras de senha: mínimo 8 caracteres, com letras, números e caractere especial.

Recuperação administrativa (somente para login que já é administrador):

```bash
python -m app.cli recuperar-admin --login <login-ou-email>
```

O comando redefine a senha, reativa o usuário e revoga todas as sessões anteriores.

## Execução

A partir de `backend/`, com o banco migrado:

```bash
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

- API: `http://127.0.0.1:8000/`
- Health check: `http://127.0.0.1:8000/api/health`
- Frontend: `http://127.0.0.1:8000/app/`
- Documentação interativa do FastAPI: `http://127.0.0.1:8000/docs`

O frontend é servido pelo próprio backend; não há etapa de build nem servidor separado.

Em produção, coloque o Uvicorn atrás de um reverse proxy com TLS e escute apenas em loopback.
O runbook em `docs/runbook-producao.md` detalha proxy, headers, backup e smoke test.

### Docker

O `Dockerfile` usa Python 3.13, instala o lock com hashes, roda como usuário não-root (UID 10001) e
expõe a porta 8000:

```bash
docker build -t macchina-engine .
docker run --rm -p 8000:8000 --env-file backend/.env macchina-engine
```

O container não inclui testes nem scripts locais.

## Testes

A suíte usa `unittest` e não exige servidor rodando. Ela também não depende de `backend/.env`:
sem banco configurado, os testes de integração são ignorados e o restante roda com repositórios em
memória (o mesmo cenário do GitHub Actions).

```bash
cd backend
python -B -m unittest discover -s tests -p "test_*.py"
```

Resultado esperado na configuração padrão:

```
Ran 371 tests
OK (skipped=70)
```

Ou seja: **371 testes executados, 301 aprovados e 70 ignorados**. Os 70 ignorados são os testes de
integração PostgreSQL que exigem opt-in e um banco isolado — eles não são executados por acidente.

### Suíte PostgreSQL (destrutiva, opt-in)

Os testes de integração usam `create_all()`/`drop_all()` e **apagam dados**. Por segurança, o código
só os executa quando as duas variáveis abaixo estão definidas **no ambiente** (não no `.env`) e a URL
aponta para um banco isolado.

O validador do projeto exige:

- driver `postgresql+psycopg`;
- host local (`localhost`, `127.0.0.1` ou `::1`);
- porta explícita **55432** (porta reservada aos testes, para nunca tocar no PostgreSQL padrão `5432`);
- banco `macchina_engine_teste`;
- usuário `macchina_teste`;
- sem parâmetros de query.

Exemplo:

```powershell
# Windows PowerShell
$env:MACCHINA_TESTES_BANCO = "1"
$env:MACCHINA_TEST_DATABASE_URL = "postgresql+psycopg://macchina_teste:<senha>@127.0.0.1:55432/macchina_engine_teste"
python -B -m unittest discover -s tests -p "test_*.py"
```

```bash
# Linux / macOS
export MACCHINA_TESTES_BANCO=1
export MACCHINA_TEST_DATABASE_URL="postgresql+psycopg://macchina_teste:<senha>@127.0.0.1:55432/macchina_engine_teste"
python -B -m unittest discover -s tests -p "test_*.py"
```

Crie o banco e a role de teste separadamente:

```sql
CREATE ROLE macchina_teste LOGIN PASSWORD '<senha-de-teste>';
CREATE DATABASE macchina_engine_teste OWNER macchina_teste;
```

Depois de uma execução destrutiva, o schema pode precisar ser recriado:

```sql
DROP SCHEMA public CASCADE;
CREATE SCHEMA public;
ALTER SCHEMA public OWNER TO macchina_teste;
```

```bash
alembic upgrade head
```

## API

Rotas públicas:

| Método | Rota | Descrição |
|---|---|---|
| `GET` | `/` | Identificação da API |
| `GET` | `/api/health` | Liveness (não verifica o banco) |
| `POST` | `/api/auth/login` | Login |
| `GET` | `/app/` | Frontend estático |

Rotas autenticadas (Bearer token):

| Grupo | Prefixo | Observação |
|---|---|---|
| Autenticação | `/api/auth` | `logout`, `me`, `trocar-senha` |
| Produtos | `/api/produtos` | CRUD, busca por SKU/código de barras, histórico, reativação |
| Referências | `/api/categorias`, `/api/marcas`, `/api/fabricantes`, `/api/fornecedores` | CRUD, histórico, reativação |
| Estoque | `/api/estoque` | saldo, movimentações, resumo, conferência |
| Veículos | `/api/veiculos` | CRUD, histórico, reativação |
| Compatibilidade | `/api/compatibilidade` | confirmação e revogação |
| Orçamentos | `/api/orcamentos` | rascunho, itens, status, versões, histórico |
| Usuários | `/api/usuarios` | criação, ativação, papel, sessões |

Formato de erro: `422` para validação, `401` para autenticação, `403` para autorização/troca de
senha pendente, `409` para conflito de estado, `429` para limite de tentativas.

## Usuários e permissões

| Permissão | Administrador | Operador |
|---|:---:|:---:|
| `produto:ler` | ✅ | ✅ |
| `produto:criar` | ✅ | ✅ |
| `produto:atualizar` | ✅ | ✅ |
| `produto:excluir` | ✅ | — |
| `referencia:ler` | ✅ | ✅ |
| `referencia:gerenciar` | ✅ | — |
| `estoque:ler` | ✅ | ✅ |
| `estoque:movimentar` | ✅ | ✅ |
| `estoque:conferir` | ✅ | — |
| `veiculo:ler` | ✅ | ✅ |
| `veiculo:gerenciar` | ✅ | — |
| `compatibilidade:ler` | ✅ | ✅ |
| `compatibilidade:confirmar` | ✅ | ✅ |
| `compatibilidade:revogar` | ✅ | — |
| `orcamento:ler` | ✅ | ✅ |
| `orcamento:gerenciar` | ✅ | ✅ |
| `usuario:gerenciar` | ✅ | — |

As permissões vêm do banco e são verificadas em cada rota no servidor. O cliente nunca envia a lista
de permissões. O último administrador ativo não pode ser desativado nem rebaixado.

## Segurança

Controles implementados e cobertos por testes:

- **Senhas:** Argon2id (`time_cost=3`, `memory_cost=64 MiB`, `parallelism=4`, hash de 32 bytes, salt
  de 16 bytes), sem criptografia caseira.
- **Sessões:** token aleatório de 32 bytes, armazenado apenas como SHA-256, expiração de 30 minutos,
  revogação em logout, desativação, troca de papel e troca de senha.
- **Rate limit de login:** 5 falhas por chave `login + origem` em 15 minutos, persistido no PostgreSQL
  e serializado por advisory lock entre processos.
- **Resposta uniforme:** usuário inexistente, inativo ou senha errada retornam o mesmo `401`, com
  verificação de hash falso para reduzir diferença de tempo.
- **RBAC no servidor:** 17 permissões, verificação por rota, sem confiança no cliente.
- **Headers:** CSP restritiva (`default-src 'self'`, sem inline), `X-Content-Type-Options`,
  `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy` e `Cache-Control: no-store` na API.
- **Frontend:** sem `innerHTML` com dados do usuário, sem armazenamento persistente de token, sem
  recursos externos.
- **Banco:** históricos append-only por trigger, `FOR UPDATE` nas operações críticas, constraints e
  chaves estrangeiras.
- **Segredos:** `.env` ignorado pelo Git; `.env.example` contém apenas valores fictícios.

Riscos e lacunas conhecidas:

- Sem MFA e sem recuperação de senha por e-mail (recuperação é local, via CLI).
- O limite de login é por `login + IP`; um atacante que varia o login não é bloqueado globalmente
  por IP.
- `/api/health` não verifica o banco; não existe `/api/ready`.
- HSTS não é habilitado pela aplicação (deve ser configurado no proxy após validar TLS).
- Sem WAF, sem rate limit global de requisições e sem observabilidade/alertas.
- Sem política de retenção/LGPD implementada; os históricos são mantidos indefinidamente.
- Sem teste de segurança automatizado (SAST/DAST) no repositório.

## Limitações conhecidas

- **Loja única:** não há RLS nem identificador de tenant.
- **Sessão sem refresh:** expira em 30 minutos e exige novo login.
- **Frontend monolítico:** `frontend/app.js` tem cerca de 97 KB, sem bundler ou módulos.
- **Testes de integração não rodam por padrão:** exigem PostgreSQL na porta 55432 e opt-in explícito.
- **Limpeza de tentativas de login é oportunista:** não há job de expurgo com prazo garantido.
- **Sem endpoint de readiness:** monitore o banco separadamente.
- **Sem migração de dados entre ambientes:** as migrations criam o schema, não importam dados.
- **Licença não definida por decisão do proprietário:** direitos autorais reservados; veja a seção final.

## Estado real do projeto

Auditoria local realizada em **2026-12-10**:

| Verificação | Resultado |
|---|---|
| Branch / commit | `main` (sincronizada com `origin/main`) |
| Working tree | limpo ao final da auditoria |
| Suíte padrão | **371 executados, 301 aprovados, 70 ignorados** |
| Suíte PostgreSQL opt-in | **371 executados, 371 aprovados, 0 ignorados** |
| Compilação Python | `compileall` sem erros |
| Dependências | `pip check` sem conflitos |
| Migrations | `0001`–`0006` (`alembic current` em `0006 (head)`) |
| GitHub Actions | execução nº 2 aprovada (Python 3.13) |
| Licença | sem `LICENSE`; direitos autorais reservados (decisão do proprietário) |
| Deploy | não realizado |
| Validação externa | não realizada |

A suíte PostgreSQL opt-in foi reexecutada em **2026-12-10** contra um cluster descartável
(PostgreSQL 18.7 em `127.0.0.1:55432`, banco `macchina_engine_teste`), com as migrations aplicadas
até `0006` antes da execução. A suíte remove as tabelas ao final, como documentado acima; o cluster
descartável foi encerrado e removido depois do teste, e a porta `5432` não foi usada.

## Documentação

- `INSTRUCOES.md` — regras de trabalho e decisões do projeto.
- `docs/runbook-producao.md` — preparação de produção, backup, proxy, TLS, health checks e smoke test.
- `docs/catalogo-demonstracao.md` — catálogo fictício de 50 peças para demonstração local.
- `docs/superpowers/specs/2026-12-02-macchina-engine-conclusao-design.md` — design técnico histórico
  (documento de projeto, não retrato do estado atual).

## Licença

**Decisão do proprietário (2026-12-10): manter o repositório público sem arquivo `LICENSE`, com
direitos autorais reservados.**

Efeito prático dessa decisão:

- o código pode ser lido e avaliado publicamente, inclusive pelas funcionalidades da própria
  plataforma GitHub;
- não há autorização explícita para copiar, modificar, redistribuir ou usar comercialmente o código
  sem permissão do autor;
- não há concessão de garantia, suporte ou compromisso de manutenção;
- a decisão pode ser revista no futuro, mas uma licença nova valeria apenas para versões publicadas
  depois dela; os commits já publicados permanecem nas condições atuais.

Qualquer mudança nessa decisão deve ser feita pelo proprietário, junto com o arquivo `LICENSE`
correspondente.

---

Autor: Leandro Dev — [github.com/Leandrodev7](https://github.com/Leandrodev7)
