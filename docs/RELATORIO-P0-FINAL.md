# Relatório final — P0 (BAIXO-06, TLS e auditoria dos seis pontos)

- **Data:** 13/12/2026
- **Projeto:** raiz do repositório CICLO
- **Branch:** `p0-ciclo` — HEAD `637ffbf7f18b88038441b76b13b1eb451e957814`
- **`main` e `origin/main`:** `39f0df255c13d7dbf242fd776b9c407dde180d23` (intactas)
- **Custo:** R$ 0,00 — nenhuma dependência nova, nenhum serviço pago, nenhum acesso à produção
- **Git:** nada commitado, nada em staged, nenhum stash, nenhum merge/push/deploy

Este documento fecha as pendências da rodada anterior
(`docs/RELATORIO-P0-PONTOS-1-6.md`): correção do **BAIXO-06** (autenticação do
PostgreSQL e role da aplicação), **revalidação de TLS** com certificados
temporários e **auditoria funcional dos seis pontos**, com evidências
reproduzíveis.

## 1. Estado inicial e final do Git

| Item | Início | Fim |
|---|---|---|
| Repositório | raiz do repositório CICLO | idêntico |
| Branch | `p0-ciclo` | `p0-ciclo` |
| HEAD | `637ffbf7f18b88038441b76b13b1eb451e957814` | `637ffbf7f18b88038441b76b13b1eb451e957814` |
| `main` | `39f0df255c13d7dbf242fd776b9c407dde180d23` | idêntico |
| `origin/main` | `39f0df255c13d7dbf242fd776b9c407dde180d23` | idêntico |
| Arquivos modificados | 30 | 30 |
| Arquivos não rastreados | 13 | 14 (13 preexistentes + este relatório) |
| Arquivos em staged | 0 | 0 |
| Stashes | 0 | 0 |
| Commits/push/merge/deploy | nenhum | nenhum |

A divergência esperada em relação ao início é apenas a documentação
(`docs/AMBIENTE-DE-TESTES.md` atualizado e `docs/RELATORIO-P0-FINAL.md` novo).
Todo o trabalho de P0/P1-A permanece presente e inalterado; os hashes dos
arquivos protegidos estão na seção 9.

## 2. Correções realizadas

1. **BAIXO-06/A — autenticação em loopback.** As seis linhas de `pg_hba.conf`
   (`local` e loopback IPv4/IPv6, incluindo `replication`) passaram de `trust`
   para **`scram-sha-256`**. As senhas foram definidas com 32 caracteres
   aleatórios (base64url), gravadas apenas nos arquivos locais ignorados
   (`backend/.env`, `backend/.env.test`) e nunca exibidas em log ou saída.
2. **BAIXO-06/B — role da aplicação.** Não é possível remover `SUPERUSER` do
   usuário bootstrap (`ERROR: The bootstrap superuser must have the SUPERUSER
   attribute`). Solução aplicada: o usuário bootstrap (OID 10) foi renomeado
   para **`ciclo_admin`** e uma nova role **`ciclo_app`** foi criada com
   privilégio mínimo (`LOGIN`, `NOSUPERUSER`, `NOCREATEDB`, `NOCREATEROLE`,
   `NOREPLICATION`, `NOBYPASSRLS`). A propriedade dos bancos `ciclo` e
   `ciclo_test` e de todos os objetos do schema `public` (tabelas, índices,
   sequences, funções) foi transferida para `ciclo_app`. O banco `postgres`
   continua com `ciclo_admin`.
3. **Credencial administrativa local.** A senha de `ciclo_admin` foi gravada em
   `backend/.env.admin` (ignorado pelo Git, ACL restrita ao usuário do Windows)
   e é usada apenas para manutenção (`ALTER SYSTEM`, ajustes de role).
4. **TLS revalidado** com certificado autoassinado temporário (SAN
   `DNS:outro-host.invalid`), três testes positivos/negativos executados e
   artefatos removidos ao final, com restauração de `ssl = off`.
5. **Migração 0006 no banco de desenvolvimento.** A migração
   `0006_checkout_token.sql` (aditiva: colunas e índice) estava aplicada apenas
   em `ciclo_test`. Foi aplicada em `ciclo` com a nova role de privilégio
   mínimo; nenhum dado foi removido.
6. **Documentação.** `docs/AMBIENTE-DE-TESTES.md` ganhou a seção de autenticação
   (BAIXO-06), instruções de recriação do cluster atualizadas e pendências
   revisadas.

## 3. Arquivos alterados

**Versionados (nesta rodada):**

| Arquivo | Alteração |
|---|---|
| `docs/RELATORIO-P0-FINAL.md` | novo relatório (este documento) |
| `docs/AMBIENTE-DE-TESTES.md` | seção 3 de autenticação, renumeração, recriação do cluster, pendências e data dos testes TLS |

**Locais, não versionados (ignorados pelo Git):**

| Arquivo | Alteração |
|---|---|
| `backend/.env` | senha de `ciclo_app` na `DATABASE_URL` (valor não exposto) |
| `backend/.env.test` | senha de `ciclo_app` na `DATABASE_URL` (valor não exposto) |
| `backend/.env.admin` | novo: usuário/senha do superusuário administrativo, ACL restrita |
| `.pgdata/pg_hba.conf` | `trust` → `scram-sha-256` nas 6 linhas |
| `.pgdata/postgresql.auto.conf` | `ssl = 'on'` durante o teste; restaurado ao estado original (sem a linha) |
| `.pgdata/server.crt`, `.pgdata/server.key` | criados para o teste TLS e removidos ao final |

**Banco (sem alteração de dados de negócio):** renomeação de role, criação de
role, transferência de ownership, definição de senha e aplicação da migração
aditiva 0006 em `ciclo`.

Nenhum outro arquivo do projeto foi tocado. Em particular, o frontend P1-A,
`mailer.js`, `authentication/service.js` e os testes do P1-A mantêm hash
idêntico (seção 9).

## 4. BAIXO-06 antes e depois

### 4.1 Antes

```text
pg_hba.conf (6 linhas efetivas):
local   all          all                       trust
host    all          all   127.0.0.1/32        trust
host    all          all   ::1/128             trust
local   replication  all                       trust
host    replication  all   127.0.0.1/32        trust
host    replication  all   ::1/128             trust

pg_roles (ciclo_app): rolsuper=t createrole=t createdb=t replication=t bypassrls=t
pg_authid (ciclo_app): rolpassword = NULL
Conexão com senha errada: aceita (trust)   -> "conectou_com_senha_errada=ciclo_app"
Conexão sem senha:         aceita (trust)   -> "conectou_sem_senha=ciclo_app"
Ownership: databases e todos os objetos de public pertenciam ao bootstrap (ciclo_app)
```

A tentativa de simplesmente remover `SUPERUSER` do usuário atual falhou:

```text
ERROR: permission denied to alter role
DETALHE: The bootstrap superuser must have the SUPERUSER attribute.
```

### 4.2 Depois

```text
pg_hba.conf (6 linhas efetivas, sem erro em pg_hba_file_rules):
local   all          all                       scram-sha-256
host    all          all   127.0.0.1/32        scram-sha-256
host    all          all   ::1/128             scram-sha-256
local   replication  all                       scram-sha-256
host    replication  all   127.0.0.1/32        scram-sha-256
host    replication  all   ::1/128             scram-sha-256

pg_roles:
ciclo_admin: rolsuper=t createrole=t createdb=t replication=t bypassrls=t canlogin=t
ciclo_app:   rolsuper=f createrole=f createdb=f replication=f bypassrls=f canlogin=t

pg_authid (ciclo_app): SCRAM-SHA-256$... (verificador SCRAM, senha não exposta)
Superusuários no cluster: 1 (apenas ciclo_admin)

Ownership:
ciclo      -> ciclo_app
ciclo_test -> ciclo_app
postgres   -> ciclo_admin
Objetos de public em ciclo e ciclo_test -> ciclo_app
```

Testes negativos de privilégio executados como `ciclo_app` (todos negados,
como esperado):

| Operação | Resultado |
|---|---|
| `SELECT` em `pg_authid` | `permission denied for table pg_authid` |
| `CREATE DATABASE` | `permission denied to create database` |
| `CREATE ROLE` | `permission denied to create role` |
| `ALTER SYSTEM` | `permission denied to set parameter` |
| `SET ROLE ciclo_admin` | `permission denied to set role "ciclo_admin"` |

Operações necessárias continuaram permitidas: DDL em `public`
(`CREATE TABLE`/`INSERT` dentro de transação com `ROLLBACK`), leitura das
tabelas e execução das migrações.

Autenticação validada (nova conexão após `pg_reload_conf()`):

| Cenário | Resultado |
|---|---|
| Senha correta | conexão aceita (`current_user = ciclo_app`) |
| Senha errada | `FATAL: password authentication failed for user "ciclo_app"` |
| Sem senha | `fe_sendauth: no password supplied` |
| `pg_hba_file_rules` | 6 regras `scram-sha-256`, coluna `error` vazia |

## 5. Configuração de autenticação do PostgreSQL antes e depois

| Item | Antes | Depois |
|---|---|---|
| Método em loopback | `trust` | `scram-sha-256` |
| Senha de `ciclo_app` | ausente (`rolpassword = NULL`) | SCRAM-SHA-256 |
| `password_encryption` | `scram-sha-256` | `scram-sha-256` (inalterado) |
| `ciclo_app` superusuário | sim | **não** |
| `ciclo_app` `CREATEDB`/`CREATEROLE` | sim/sim | não/não |
| `ciclo_app` `REPLICATION`/`BYPASSRLS` | sim/sim | não/não |
| Superusuário administrativo | `ciclo_app` (bootstrap) | `ciclo_admin` (bootstrap renomeado) |
| Credencial da aplicação | não usada (trust) | `backend/.env` e `backend/.env.test` |
| Credencial administrativa | inexistente | `backend/.env.admin` (ignorado, ACL restrita) |

A aplicação e a suíte usam apenas `ciclo_app`. O acesso administrativo não é
necessário para a operação normal e não é usado por nenhum teste.

## 6. Evidências dos testes TLS

Certificado temporário gerado localmente (OpenSSL 3.5.7), validade de 1 dia:

```text
subject=CN=127.0.0.1
X509v3 Subject Alternative Name: DNS:outro-host.invalid
SHA-256 server.crt: 1A0C74365E1A85AE8BC1347B2DC2705A808E1AD9B390A7C046DE4D3FDC4EAFED
SHA-256 server.key: 3DB2347B83EB18BF04AE7CFBF8CCBAC05BE764DB4F376FA2B7491BF8BCCE2867
```

`ALTER SYSTEM SET ssl = on` + `SELECT pg_reload_conf()` → `SHOW ssl = on`.
Os três testes que ficam SKIP sem TLS passaram:

| Teste (`backend/tests/unit/db-ssl-config.test.js`) | Resultado |
|---|---|
| `pg rejeita certificado nao confiavel no modo verify-full` | **pass** |
| `pg rejeita hostname incorreto mesmo com certificado confiavel` | **pass** |
| `db.js em producao usa ssl explicito e falha contra certificado invalido` | **pass** |

Arquivo completo: **11 testes, 11 passando, 0 falhas, 0 pulados**.

Comprovação adicional com `psql` (mesma cadeia, hostname e CA):

| Cenário | Comando (resumo) | Resultado |
|---|---|---|
| Conexão válida aceita | `host=outro-host.invalid hostaddr=127.0.0.1 sslmode=verify-full sslrootcert=server.crt` | `ok=ciclo_app ssl=true tls=TLSv1.3` |
| Certificado não confiável rejeitado | mesma conexão com `sslrootcert=system` | `erro de SSL: certificate verify failed` |
| Hostname incompatível rejeitado | `host=localhost` com a CA correta | `certificado do servidor para "outro-host.invalid" não corresponde ao nome do hospedeiro "localhost"` |

O log do cluster registrou os eventos correspondentes:

```text
FATAL: password authentication failed for user "ciclo_app"
DETAIL: Connection matched ... pg_hba.conf line 119: ... scram-sha-256
LOG: parameter "ssl" changed to "on"
LOG: could not accept SSL connection: tlsv1 alert unknown ca
```

Suíte completa com TLS habilitado: **222 testes, 222 passando, 0 falhas,
0 pulados, 84,3 s**.

**Limpeza:** `ALTER SYSTEM RESET ssl` (arquivo `postgresql.auto.conf` voltou a
conter apenas o cabeçalho original), `server.crt` e `server.key` removidos
(ausência confirmada), cluster reiniciado (`PID 9116`) e `SHOW ssl = off`
confirmado. Nenhum dado foi apagado.

## 7. Resultado da suíte completa

Todos os comandos executados em `backend/` e com testes de banco **sequenciais**
(`--test-concurrency=1`, como definido em `package.json`; os testes de
integração compartilham o `ciclo_test`).

| Verificação | Resultado |
|---|---|
| `npm run migrate:test` | 0 migrações aplicadas, 6 verificadas (idempotente) |
| `npm run migrate` (desenvolvimento) | `0006_checkout_token.sql` aplicada; nova execução: 0 aplicadas |
| `npm run test:unit` (isolado, sem `.env`) | 137 testes, **134 passando**, 0 falhas, **3 pulados** (TLS) |
| `tests/integration/auth.test.js` | 11/11 passando |
| `tests/integration/payments-webhooks.test.js` | 14/14 passando |
| `tests/integration/plans-customers.test.js` | 8/8 passando |
| `tests/integration/p0-security.test.js` | 11/11 passando |
| `tests/integration/db-integrity.test.js` | 8/8 passando |
| `security` + `session-validation` + `webhook-payload` + `documento` + `login-delay` + `log-redaction` | 33/33 passando |
| Os três testes TLS com TLS habilitado | 3/3 passando (0 pulados) |
| Suíte completa **com TLS habilitado** | **222 testes, 222 passando, 0 falhas, 0 pulados**, 84,3 s |
| Suíte completa **estado final (sem TLS)** | **222 testes, 219 passando, 0 falhas, 3 pulados**, 53,1 s |
| `node --check` (`src`, `tests`, `scripts`, `frontend/assets/js/api.js`) | 84 arquivos, 0 falhas |
| `git diff --check` / staged | exit 0 / exit 0 |
| Aplicação com as permissões finais | `/api/health` → 200 `{"status":"ok","banco":"ok"}`; `/api/planos` sem sessão → 401; `/` → 200 |

Os 3 pulados no estado final são exatamente os testes TLS, que dependem de
`ssl = on` e de `.pgdata/server.crt`; o motivo reportado pelo Node é
`SKIP certificado do cluster ausente (.pgdata/server.crt)`. Eles **não** foram
convertidos em aprovados.

## 8. Integridade dos bancos e dados preservados

| Banco | Antes | Depois |
|---|---|---|
| `ciclo` | 6 usuários, 5 clientes, 3 planos, 3 assinaturas, 6 pagamentos, 20 auditoria, 5 migrações | mesmos registros + migração 0006 (colunas/índice) |
| `ciclo_test` | base efêmera de testes, 6 migrações | preservada; dados recriados pelos testes a cada execução |
| `postgres` | base administrativa vazia | inalterada |

- Nenhum banco, tabela, registro ou dado existente foi apagado.
- A migração 0006 é **aditiva** (duas colunas nullable, um índice e ajuste de
  validade de tokens existentes); não remove nem reescreve pagamentos.
- `migrate:test` rodou com `ciclo_app` sem superusuário (0 aplicadas, 6
  verificadas), comprovando que o fluxo de migração funciona com privilégio
  mínimo.
- Ownership confirmado no catálogo: bancos `ciclo`/`ciclo_test` e objetos de
  `public` pertencem a `ciclo_app`; `postgres` pertence a `ciclo_admin`.
- Cluster reiniciado e integridade verificada (contagens acima, `SHOW ssl =
  off`, autenticação SCRAM ativa); ao final da rodada foi parado novamente,
  como no estado inicial.

## 9. Hashes e localização dos backups

**Backup novo desta rodada (antes de qualquer alteração):**

| Item | Valor |
|---|---|
| Diretório | `C:\tmp\CICLO-backup-p0final-20261213-201847` |
| Arquivos no manifesto | 378 |
| Verificação | 378/378 hashes conferem com a origem, 0 divergências |
| SHA-256 do manifesto | `CB59D9C36548747235BE004BA2DB13DDF7FAE3D64D476AB8F82ADE31B1FB37D5` |
| `pg_hba.conf` original | `C:\tmp\CICLO-backup-p0final-20261213-201847\pgdata-config\pg_hba.conf.original` — SHA-256 `51F07A258631210A86ED4F7C9D995B61B60AB153D9FB2C1A74B7C47B17D33D49` |
| `postgresql.auto.conf` original | `...\pgdata-config\postgresql.auto.conf.original` |

Todo o conteúdo do projeto (código, testes, docs, `.git`) foi copiado; apenas
`node_modules`, `.pgdata` (backup próprio do cluster não é necessário — nenhum
dado foi apagado), `.tmp`, `.local-outbox` e `*.log` ficaram de fora.

**Backups anteriores conferidos:** `CICLO-backup-final-20261212-230443`
(406/406, manifesto `011DFE6C…9EE9`), `CICLO-snapshot-rodada3-20261212-232858`
(374/374, `226677AB…D5EF`) e `CICLO-snapshot-rodada-final-20261212-235221`
(379/379, `983C76BF04E1DFC14C360BC2750888D2C11926FC3580AC8C8B7F9F7249632F6A`).

**Arquivos protegidos (hash atual = hash do backup e do snapshot anterior):**

```text
24B7834CDEAB0BE1CC409AD41D3CC3A54DFF7720DFC099D3390DAD27DF244B30  frontend/assets/css/styles.css
527A76E4E87679BE6CFE704430ADF7F6D2A8DD9C41016EC8303AB4F01F5D2491  frontend/redefinir-senha.html
6E8AB65781B90FCE0FFDC5560E5221FBD1ED89E4258F8E4FB06EC91B58ED6AA7  frontend/verificar-email.html
27FCB78416287633481FF14E69C553DAEE85405C231554354909CA8ACCC0C7AD  backend/src/shared/mailer.js
FCE345A9DCBFB1B0717ACE9D8A499ABC7208EACC48BC6C1E81E393333F4FBD46  backend/src/modules/authentication/service.js
7FB34CF0DE2A9F1302593B5329FC381E4A151C9470006547F23CC582B52DFC4E  backend/tests/integration/p1a-tokens.test.js
7BE7E85406D9AA1937EA86BAC59937866E73E07C76FCA3CB7A34E9388CC95767  backend/tests/unit/mailer-ambiente.test.js
```

## 10. Pendências reais

1. **Testes TLS voltam a SKIP no estado final** porque os certificados
   temporários foram removidos conforme o escopo. Para reexecutar: gerar o
   certificado com SAN `DNS:outro-host.invalid`, habilitar `ssl = on` e rodar a
   suíte (passo a passo em `docs/AMBIENTE-DE-TESTES.md`). Poderiam ser
   automatizados por um script de preparação, o que não foi solicitado.
2. **TLS com CA pública/produção não foi testado** — exige acesso a produção,
   não autorizado. Os testes cobrem o cluster local com certificado
   autoassinado.
3. **`backend/.env.admin`** guarda a credencial do superusuário local. É
   ignorado pelo Git e tem ACL restrita; deve ser rotacionado/removido se o
   cluster for aposentado e nunca reutilizado em produção.
4. **Ownership da aplicação:** `ciclo_app` é dono de `ciclo`, `ciclo_test` e dos
   objetos de `public` porque as migrações criam e alteram tabelas com o mesmo
   usuário da aplicação. Se uma migração futura exigir extensão ou operação
   superusuário, ela deve ser aplicada com `ciclo_admin` e o privilégio
   documentado.
5. **Calibragem do teto global de login:** os padrões (10 tentativas/h, atraso
   progressivo de 200 ms até 2 s) continuam conservadores e configuráveis;
   ajuste fino depende de dados reais de produção.
6. **Testes de banco não podem rodar em paralelo** entre arquivos: todos usam o
   mesmo `ciclo_test` e o `package.json` já fixa `--test-concurrency=1`.

## 11. Itens fora de escopo e não executados

- Acesso a bancos/serviços de produção: **não realizado**.
- Certificados de CA pública e testes TLS contra produção: **não realizados**.
- Serviços, APIs ou dependências pagas: **nenhum**.
- `commit`, `push`, `merge` ou `deploy`: **nenhum**.
- Alteração de `main`/`origin/main`: **nenhuma**.
- Exclusão de bancos, tabelas, registros ou dados: **nenhuma**.
- Enfraquecimento de autenticação para facilitar testes: **nenhum**.
- Conversão de testes pulados em aprovados: **nenhuma**.
