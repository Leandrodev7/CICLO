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

## 3. Ciclo de vida do cluster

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

## 4. Preparar e executar os testes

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

## 5. Guardas de segurança

- `backend/src/config/index.js` valida o destino efetivo com o mesmo parser do
  driver `pg` e exige, em modo de teste: host `127.0.0.1`, porta `5433`,
  banco `ciclo_test`, `NODE_ENV=test` e URL sem query string.
- `backend/src/shared/db.js` executa essa validação **antes** de criar o pool.
- Um `DATABASE_URL` apontando para `ciclo`, `postgres`, porta `5432`, host remoto
  ou contendo query string é recusado com erro claro e sem expor credenciais.

## 6. Solução de problemas

| Sintoma | Causa provável | Ação |
|---|---|---|
| `Cluster de teste nao encontrado em .../.pgdata` | cluster ausente/movido | recriar o cluster local conforme a seção 7 |
| `Cluster de teste ja esta parado` | `status` sem instância ativa | `npm run db:test:start` |
| `... nao aceita conexoes em 127.0.0.1:5433` | porta ocupada ou instância em outra porta | `npm run db:test:status` e revisar `server.log` |
| `a DATABASE_URL de teste nao pode conter parametros de query` | URL com `?...` | remover a query string do `.env.test` |
| `Operacao bloqueada: os testes devem usar o host 127.0.0.1` | host diferente | corrigir `DATABASE_URL` |
| `EBADENGINE` no npm | Node abaixo de 22.9.0 | atualizar Node |

Logs do cluster: `CICLO/.pgdata/server.log`.

## 7. Recriar o cluster (ambiente novo)

Se `CICLO/.pgdata` não existir, crie um cluster dedicado (nunca use o serviço
global nem a porta 5432):

```powershell
$bin = "C:\Program Files\PostgreSQL\18\bin"
& "$bin\initdb.exe" -D "C:\Users\<usuario>\Documents\CICLO\.pgdata" -U ciclo_app -A trust -E UTF8
& "$bin\pg_ctl.exe" -D "C:\Users\<usuario>\Documents\CICLO\.pgdata" -l "C:\Users\<usuario>\Documents\CICLO\.pgdata\server.log" -o "-p 5433 -h 127.0.0.1" start
& "$bin\createdb.exe" -h 127.0.0.1 -p 5433 -U ciclo_app ciclo
& "$bin\createdb.exe" -h 127.0.0.1 -p 5433 -U ciclo_app ciclo_test
```

Depois, a partir de `backend/`: `npm run migrate` (banco `ciclo`) e
`npm run migrate:test` (banco `ciclo_test`).

## 8. Pendências conhecidas

- O cluster local usa `trust` em loopback e o role `ciclo_app` é superusuário.
  Não há exposição de rede, mas o endurecimento (SCRAM + role sem `SUPERUSER`)
  exige recriar/ajustar o cluster com backup e janela de manutenção — fora do
  escopo desta correção e documentado como pendência.
