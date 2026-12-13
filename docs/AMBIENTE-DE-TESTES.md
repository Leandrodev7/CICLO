# Ambiente de Testes — CICLO

Guia do cluster PostgreSQL dedicado aos testes automatizados do backend.
Todo o fluxo roda **localmente**, sem serviços pagos e sem tocar no
PostgreSQL global da máquina.

## 1. Pré-requisitos

- Node.js **>= 22.9.0**. Os scripts `dev`, `start`, `migrate`, `seed`, `admin`
  e `worker` usam `--env-file-if-exists`, recurso disponível a partir do
  Node.js 22.9.0; versões 22.6–22.8 encerram com `bad option`.
- PostgreSQL 16, 17 ou 18 instalado em `C:\Program Files\PostgreSQL\<versão>\bin`.
- O cluster de teste existente em `CICLO/.pgdata` (diretório ignorado pelo Git).

O cluster é **exclusivo do CICLO**:

| Item | Valor fixo |
|---|---|
| Diretório de dados | `CICLO/.pgdata` |
| Host | `127.0.0.1` |
| Porta | `5433` |
| Banco de teste | `ciclo_test` |
| Banco de desenvolvimento | `ciclo` (não é usado pelos testes) |

> O script de controle **não** aceita `PGDATA_TEST`/`PGPORT_TEST`. Diretório,
> host e porta são constantes; qualquer tentativa de redirecionar é bloqueada.

## 2. Configuração do `.env.test`

Copie o exemplo e ajuste apenas o que for local:

```powershell
Copy-Item backend/.env.test.example backend/.env.test
```

`backend/.env.test` é ignorado pelo Git. Ele deve apontar para
`postgresql://<usuario>:<senha>@127.0.0.1:5433/ciclo_test`, **sem query string**
(o guard rejeita `?host=`, `?port=`, `?db=` e qualquer outro parâmetro).

## 3. Autenticação do cluster (BAIXO-06)

O cluster usa **`scram-sha-256`** em todas as linhas de `pg_hba.conf` (local e
loopback, inclusive `replication`). Não há mais `trust`.

- **`ciclo_app`** é a conta da aplicação e dos testes: `LOGIN`, sem `SUPERUSER`,
  `CREATEDB`, `CREATEROLE`, `REPLICATION` ou `BYPASSRLS`. Ela é dona dos bancos
  `ciclo` e `ciclo_test` e dos objetos do schema `public` — o mínimo necessário
  para rodar as migrações.
- **`ciclo_admin`** é o superusuário administrativo (o usuário bootstrap do
  cluster, renomeado). A senha fica em `backend/.env.admin`, arquivo ignorado
  pelo Git e com ACL restrita ao usuário do Windows. Use-o apenas para
  manutenção (por exemplo, `ALTER SYSTEM`), nunca na aplicação.
- As senhas de `ciclo_app` ficam em `backend/.env` e `backend/.env.test`
  (também ignorados). Para trocar: `ALTER ROLE ciclo_app PASSWORD '...'` e
  atualizar os dois arquivos. A senha nunca deve ser versionada.

## 4. Ciclo de vida do cluster

Execute a partir de `backend/`:

```powershell
npm run db:test:start     # inicia o cluster em 127.0.0.1:5433
npm run db:test:status    # confirma PID, diretório e porta
npm run db:test:stop      # para o cluster (modo fast)
```

O que o script garante antes de qualquer ação:

1. O diretório é exatamente `CICLO/.pgdata` (resolvido e validado por caminho real).
2. O diretório contém `PG_VERSION` e está dentro da raiz do projeto.
3. O PID de `postmaster.pid` existe, é um processo PostgreSQL e pertence ao
   diretório esperado, com porta `5433`.
4. A instância aceita conexões em `127.0.0.1:5433` (`pg_isready`).

Se qualquer verificação falhar, o comando é abortado — o script nunca executa
`pg_ctl stop` contra um cluster de outro projeto e nunca usa o serviço do Windows.

## 5. Preparar e executar os testes

```powershell
npm run migrate:test      # aplica as migrações no ciclo_test
npm run test:unit         # testes unitários (não usam banco)
npm run test:integration  # testes de integração (usam ciclo_test)
npm test                  # suíte completa (unit + integration)
```

Os testes de integração chamam `limparBanco()` em `beforeEach`. A limpeza:

- valida o alvo (`validarBancoDeTeste()`) antes de qualquer operação;
- executa `DISABLE TRIGGER`, `TRUNCATE ... RESTART IDENTITY CASCADE` e
  `ENABLE TRIGGER` **na mesma transação**, garantindo que o trigger de proteção
  da auditoria volte a ficar habilitado mesmo em caso de erro.

### Testes TLS (opcionais)

Três testes de integração exercitam `sslmode=verify-full` de verdade e exigem:

- `ssl = on` em `.pgdata/postgresql.auto.conf`;
- certificado/chave em `.pgdata/server.crt` e `.pgdata/server.key`, com SAN
  `DNS:outro-host.invalid` para o teste de hostname incorreto.

Sem esses artefatos os três testes retornam **SKIP** (não falham). Em
13/12/2026 a suíte foi revalidada com TLS habilitado e fechou 222/222 (84,3 s);
após a remoção dos artefatos temporários, a mesma suíte fechou 219 passando +
3 SKIP (53,1 s). Para recriar:

```powershell
# exemplo local (não usar em produção)
openssl req -new -x509 -days 1 -nodes -newkey rsa:2048 `
  -keyout .pgdata/server.key -out .pgdata/server.crt `
  -subj "/CN=127.0.0.1" -addext "subjectAltName=DNS:outro-host.invalid"
```

Depois: `ALTER SYSTEM SET ssl = on;` e `SELECT pg_reload_conf();`.

## 6. Guardas de segurança

- `backend/src/config/index.js` valida o destino efetivo com o mesmo parser do
  driver `pg` e exige, em modo de teste: host `127.0.0.1`, porta `5433`,
  banco `ciclo_test`, `NODE_ENV=test` e URL sem query string.
- `backend/src/shared/db.js` executa essa validação **antes** de criar o pool.
- Um `DATABASE_URL` apontando para `ciclo`, `postgres`, porta `5432`, host remoto
  ou contendo query string é recusado com erro claro e sem expor credenciais.

## 7. Solução de problemas

| Sintoma | Causa provável | Ação |
|---|---|---|
| `Cluster de teste nao encontrado em .../.pgdata` | cluster ausente/movido | recriar o cluster local conforme a seção 8 |
| `Cluster de teste ja esta parado` | `status` sem instância ativa | `npm run db:test:start` |
| `... nao aceita conexoes em 127.0.0.1:5433` | porta ocupada ou instância em outra porta | `npm run db:test:status` e revisar `server.log` |
| `a DATABASE_URL de teste nao pode conter parametros de query` | URL com `?...` | remover a query string do `.env.test` |
| `Operacao bloqueada: os testes devem usar o host 127.0.0.1` | host diferente | corrigir `DATABASE_URL` |
| `EBADENGINE` no npm | Node abaixo de 22.9.0 | atualizar Node |

Logs do cluster: `CICLO/.pgdata/server.log`.

## 8. Recriar o cluster (ambiente novo)

Se `CICLO/.pgdata` não existir, crie um cluster dedicado (nunca use o serviço
global nem a porta 5432):

```powershell
$bin = "C:\Program Files\PostgreSQL\18\bin"
& "$bin\initdb.exe" -D "C:\Users\<usuario>\Documents\CICLO\.pgdata" -U ciclo_admin -A scram-sha-256 --pwfile="C:\caminho\admin.pw" -E UTF8
& "$bin\pg_ctl.exe" -D "C:\Users\<usuario>\Documents\CICLO\.pgdata" -l "C:\Users\<usuario>\Documents\CICLO\.pgdata\server.log" -o "-p 5433 -h 127.0.0.1" start
& "$bin\createdb.exe" -h 127.0.0.1 -p 5433 -U ciclo_admin ciclo
& "$bin\createdb.exe" -h 127.0.0.1 -p 5433 -U ciclo_admin ciclo_test
```

Em seguida, conecte como `ciclo_admin` e crie a conta de aplicação com
privilégio mínimo:

```sql
CREATE ROLE ciclo_app LOGIN PASSWORD '<senha-forte>' NOSUPERUSER NOCREATEDB
  NOCREATEROLE NOREPLICATION NOBYPASSRLS;
ALTER DATABASE ciclo OWNER TO ciclo_app;
ALTER DATABASE ciclo_test OWNER TO ciclo_app;
```

`initdb -A scram-sha-256` exige um arquivo de senha (`--pwfile`); tanto ele
quanto as senhas em `backend/.env` e `backend/.env.test` nunca devem ser
versionados. Depois, a partir de `backend/`: `npm run migrate` (banco `ciclo`)
e `npm run migrate:test` (banco `ciclo_test`).

## 9. Pendências conhecidas

- O cluster local agora usa `scram-sha-256` e `ciclo_app` não é superusuário
  (BAIXO-06 resolvido). O superusuário administrativo (`ciclo_admin`) existe
  apenas para manutenção local; a aplicação e os testes nunca o utilizam.
