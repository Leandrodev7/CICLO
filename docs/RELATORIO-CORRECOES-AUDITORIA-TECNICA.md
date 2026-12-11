# Relatório de Correções — Auditoria Técnica do CICLO

- **Data:** 11/12/2026
- **Projeto:** `C:\Users\Lenovo Inc\Documents\CICLO`
- **Backend:** `C:\Users\Lenovo Inc\Documents\CICLO\backend`
- **Base:** `docs/RELATORIO-AUDITORIA-TECNICA-FINAL.md` (parecer anterior: APROVADO COM RESSALVAS — 0 críticos, 0 altos, 2 médios, 6 baixos)
- **Custo:** R$ 0,00 (nenhuma dependência nova, nenhum serviço pago)

## 1. Estado inicial e backups

Antes de qualquer alteração:

- Branch `main`, commit `1c8886e6e11952ed237183caa7c8efabb129da4a`, `origin` = `https://github.com/Leandrodev7/CICLO.git`.
- Nada staged; trabalho pendente preservado (5 arquivos modificados + arquivos novos da tarefa anterior).
- Backup criado em `.tmp/correcao-auditoria-20261211-134627/`, com cópias dos arquivos e `HASHES-ANTES.txt`.
- Hashes SHA-256 registrados antes (tabela da seção 6).

Nenhum banco, cluster ou dado foi apagado. O cluster de teste e o banco de desenvolvimento foram preservados.

## 2. MÉDIO-01 — Bypass do guard por query string

### Causa

O driver `pg` interpreta a `DATABASE_URL` com `pg-connection-string`, que copia **todos** os parâmetros de query para a configuração e dá precedência a `host`/`port` sobre a autoridade da URL. O guard anterior validava apenas `new URL()`, então URLs como `...ciclo_test?host=remoto&port=5432` passavam na validação mas o driver conectaria em outro destino.

### Correção aplicada

Em `backend/src/config/index.js`, `validarBancoDeTeste()` agora:

1. Exige `NODE_ENV=test`.
2. Aceita somente protocolo `postgres`/`postgresql`.
3. **Rejeita qualquer query string** (`url.search !== ""`) — fecha `?host=`, `?port=`, `?db=` e parâmetros não previstos.
4. Valida o **destino efetivo** com o mesmo parser do driver (`new pg.Client({ connectionString }).connectionParameters`).
5. Exige exatamente host `127.0.0.1`, porta `5433` e banco `ciclo_test`.
6. Não expõe usuário, senha nem URL completa nas mensagens de erro.

O guard continua sendo chamado antes da criação do pool (`src/shared/db.js`), em `validarConfiguracao()` e antes do `TRUNCATE` (`tests/helpers/db.js`). Desenvolvimento e produção não executam o guard (`config.teste === false`).

### Testes específicos

`backend/tests/unit/config-guard.test.js` cobre: alvo válido; porta 5432; banco `ciclo`; banco `postgres`; host remoto; `localhost`; IPv6; porta alternativa; ausência de porta; queries `?port=5432`, `?host=remoto`, `?db=ciclo`, `?sslmode=require` e parâmetro arbitrário; URL inválida; protocolo não PostgreSQL; exigência de `NODE_ENV=test`.

## 3. MÉDIO-02 — Alvos arbitrários no controle do cluster

### Causa

`backend/scripts/postgres-test.mjs` usava `PGDATA_TEST` e `PGPORT_TEST` como diretório e porta. Isso permitia apontar `pg_ctl stop` para outro cluster e iniciar o cluster do CICLO na porta 5432.

### Correção aplicada

O script foi reescrito com alvo fixo:

- Diretório sempre `<raiz do projeto>/.pgdata` (`resolverDataDir`); **nenhuma variável externa** altera diretório ou porta.
- Host `127.0.0.1` e porta `5433` são constantes exportadas.
- `validarDataDir()` resolve o caminho real (`realpath`), exige `PG_VERSION` e confirma que o diretório pertence à raiz do projeto.
- `interpretarPid()`/`lerPidFile()` leem `postmaster.pid` (PID, diretório e porta).
- `processoExiste()` + `processoEhPostgres()` confirmam que o PID é realmente um processo PostgreSQL (via `tasklist` no Windows, `ps` fora dele).
- `verificarInstancia()` confirma diretório, porta `5433` e resposta de `pg_isready` **antes** de agir — inclusive antes de `pg_ctl stop`.
- `start`, `stop` e `status` preservados via `db:test:start|stop|status`.
- `spawnSync` com array de argumentos (sem shell), tratando caminhos com espaços (`Program Files`, `Lenovo Inc`).

### Testes específicos

`backend/tests/unit/postgres-test-script.test.js` comprova que `PGDATA_TEST`/`PGPORT_TEST` não alteram `HOST`, `PORTA` nem `resolverDataDir()`; que diretórios fora do projeto e diretórios internos que não são `.pgdata` são rejeitados; que `postmaster.pid` válido é interpretado e inválido é recusado; e que o próprio processo Node não é confundido com PostgreSQL.

## 4. Achados BAIXOS — situação individual

| ID | Situação | O que foi feito |
|---|---|---|
| BAIXO-03 | **Corrigido** | `verificarInstancia()` lê `postmaster.pid` (diretório e porta) e confirma `pg_isready` em `127.0.0.1:5433`. `status` agora comprova a porta efetiva e recusa PID/diretório/porta divergentes. |
| BAIXO-04 | **Corrigido** | `limparBanco()` usa `comTransacao`: `DISABLE TRIGGER` + `TRUNCATE` + `ENABLE TRIGGER` na mesma transação. Falha em qualquer passo faz rollback e mantém o trigger de auditoria habilitado. |
| BAIXO-05 | **Corrigido** | `engines.node` alterado de `>=26.0.0` para `>=22.6.0` — versão em que os glob patterns do runner de testes passaram a existir; ambiente validado em Node 22.23.1. |
| BAIXO-06 | **Pendência documentada** | `trust` em loopback + role `ciclo_app` superusuário. Endurecer exigiria ajustar/recriar o cluster com backup e janela de manutenção; fora do escopo e sem risco de rede. Registrado em `docs/AMBIENTE-DE-TESTES.md`. |
| BAIXO-07 | **Não alterado (por instrução)** | `main` continua sem upstream. Nenhum `git branch --set-upstream` executado. |
| BAIXO-08 | **Corrigido** | Criado `docs/AMBIENTE-DE-TESTES.md` com pré-requisitos, ciclo de vida do cluster, `migrate:test`, suíte, guardas, troubleshooting e recriação do cluster. `.env.test.example` aponta para o guia. |

## 5. Arquivos modificados e criados

| Arquivo | Natureza |
|---|---|
| `backend/src/config/index.js` | modificado (MÉDIO-01) |
| `backend/scripts/postgres-test.mjs` | reescrito (MÉDIO-02 + BAIXO-03) |
| `backend/tests/helpers/db.js` | modificado (BAIXO-04) |
| `backend/package.json` | modificado (BAIXO-05) |
| `backend/.env.test.example` | modificado (referência ao guia) |
| `backend/tests/unit/config-guard.test.js` | criado |
| `backend/tests/unit/postgres-test-script.test.js` | criado |
| `docs/AMBIENTE-DE-TESTES.md` | criado (BAIXO-08) |
| `docs/RELATORIO-CORRECOES-AUDITORIA-TECNICA.md` | criado (este relatório) |

`backend/src/shared/db.js` **não** foi alterado nesta tarefa (hash idêntico ao inicial).

## 6. Hashes SHA-256 — antes e depois

| Arquivo | Antes | Depois |
|---|---|---|
| `backend/package.json` | `49F8C703…AC02` | `CB4655B9…A183` |
| `backend/src/config/index.js` | `D4B1B054…7C05` | `F705BE67…3EDB` |
| `backend/src/shared/db.js` | `DBC7C200…C82E` | `DBC7C200…C82E` (inalterado) |
| `backend/tests/helpers/db.js` | `16FD6EA5…D83B` | `EE30C36F…3B13` |
| `backend/scripts/postgres-test.mjs` | `305D1799…27FA` | `3AD14BAE…BB8F` |
| `backend/.env.test.example` | `2A90DEA7…39B0` | `48CFA1A8…69B6` |

Hashes completos:

```
ANTES
49F8C7030FBC451BBE153940AE905744521EC19F7AA8A9D9FA1451EA4532AC02  backend\package.json
D4B1B05416D80C1DB3D573D8494382534D6CCEAC6A8F015BB60E548282B97C05  backend\src\config\index.js
DBC7C200826BF85483A23FA742B61666AE187E18982E1B9E41A8415A45BBC82E  backend\src\shared\db.js
16FD6EA59B6722274A5299235A840ACEAB15B17C3159A553B1F29331D329D83B  backend\tests\helpers\db.js
305D17997AF2490AE547289348FD540F3BD96A43BA938C6AEFC042BCF3E327FA  backend\scripts\postgres-test.mjs
2A90DEA7DCB7EB7ED23DEB1950432C69607AB58C345B7B59882E16C3CE8239B0  backend\.env.test.example

DEPOIS
CB4655B9778C160531AD7C5BBC48492018E038EEACBBEBF69E72919AA80BA183  backend\package.json
F705BE6799383D5DC132BF4235A3C0488B07F9E0391277EA6673302268F53EDB  backend\src\config\index.js
DBC7C200826BF85483A23FA742B61666AE187E18982E1B9E41A8415A45BBC82E  backend\src\shared\db.js
EE30C36F42A8C2CC936E526CD6E2CCFFFFE2C3C55A474C137A0ABE3ACC153B13  backend\tests\helpers\db.js
3AD14BAED9E6E3A0A6B1EF94267A65BEA57AC3F313A4E045909A80AE0167BB8F  backend\scripts\postgres-test.mjs
48CFA1A86CA016A29A6739F79C696A4D933C6C002BB49FED077D031F579869B6  backend\.env.test.example

NOVOS
28FE780CFC3A51465DBAEB8DD96CC8C61785E1826DA64EE9B1B5969C573DD72F  backend\tests\unit\config-guard.test.js
FF8BC35A890B8FAD3B16F74E9FD79CD86C06F9A2F85C8A8331F4D627698DCF58  backend\tests\unit\postgres-test-script.test.js
DB732E3C2447A55914454D637B6E08FA992636C49EC0BC85C93C3B9D3D8D9C32  docs\AMBIENTE-DE-TESTES.md
```

## 7. Validação executada (resultados reais)

### 7.1 Sintaxe e JSON

`node --check` passou em `config/index.js`, `shared/db.js`, `tests/helpers/db.js`, `scripts/postgres-test.mjs`, `config-guard.test.js` e `postgres-test-script.test.js`. `package.json` validado por parse.

### 7.2 Testes unitários

```
npm run test:unit
# tests 41 | pass 41 | fail 0 | skipped 0
```

(16 testes anteriores + 25 novos de guard e script.)

### 7.3 Comprovação de bloqueios do guard (execução real, sem conexão)

| Caso | Resultado |
|---|---|
| Alvo válido `127.0.0.1:5433/ciclo_test` | PERMITIDO |
| Porta 5432 | BLOQUEADO (`a porta 5432 nao pode ser usada`) |
| Banco `ciclo` | BLOQUEADO (`so podem usar o banco "ciclo_test"`) |
| Banco `postgres` | BLOQUEADO |
| Host remoto | BLOQUEADO (`devem usar o host 127.0.0.1`) |
| `localhost` | BLOQUEADO |
| `?port=5432` / `?host=remoto` / `?db=ciclo` / `?sslmode=require` | BLOQUEADO (`nao pode conter parametros de query`) |

### 7.4 Comprovação de que variáveis externas não redirecionam o script

Com `PGDATA_TEST=C:\outro\cluster` e `PGPORT_TEST=5432` no ambiente:

```
HOST = 127.0.0.1
PORTA = 5433
dataDir = C:\Users\Lenovo Inc\Documents\CICLO\.pgdata
BLOQUEADO  fora do projeto
BLOQUEADO  backend (dentro do projeto, mas não é .pgdata)
```

### 7.5 Status real do cluster (somente leitura)

```
npm run db:test:status
Cluster de teste ativo: PID 14364 em 127.0.0.1:5433 (C:\Users\Lenovo Inc\Documents\CICLO\.pgdata).
```

O script confirmou PID, diretório e porta antes de reportar — o cluster **não** foi iniciado nem parado nesta etapa.

### 7.6 Isolamento do banco e preservação dos dados

Antes e depois dos testes de integração:

| Verificação | Antes | Depois |
|---|---|---|
| `data_directory` | `C:/Users/.../CICLO/.pgdata` | igual |
| `port` / `listen_addresses` | `5433` / `127.0.0.1` | igual |
| Bases | `ciclo`, `ciclo_test`, `postgres`, templates | igual |
| `ciclo_test` tabelas / migrações | 12 / 5 | 12 / 5 |
| `ciclo_test` usuários | 0 | 0 |
| Trigger `auditoria_sem_truncate` | habilitado (`O`) | habilitado (`O`) |
| **Banco dev `ciclo`** | 6 usuários / 5 clientes / 3 planos | **6 / 5 / 3 (inalterado)** |
| Serviço `postgresql-x64-18` | `Stopped` | `Stopped` |
| Listener | somente `127.0.0.1:5433` | somente `127.0.0.1:5433` |

Nada escuta em 5432; o serviço global permaneceu intocado.

### 7.7 Desenvolvimento e produção preservados

```
NODE_ENV=development → teste=false, validarConfiguracao=OK
NODE_ENV=production  → teste=false, validarConfiguracao=OK
```

O guard só executa em `NODE_ENV=test`.

### 7.8 Testes de integração

```
npm run test:integration
# tests 48 | pass 48 | fail 0
```

### 7.9 Suíte completa

```
npm test
# tests 89 | pass 89 | fail 0 | cancelled 0 | skipped 0
```

Código de saída 0. Os 89 testes = 41 unitários + 48 de integração.

## 8. Estado do Git (após as correções)

- Branch `main`, commit `1c8886e`; `origin/main` idêntico; remoto correto (`Leandrodev7/CICLO`).
- **Nada staged** (`git diff --cached` vazio).
- Modificados: `backend/.env.test.example`, `backend/package.json`, `backend/src/config/index.js`, `backend/src/shared/db.js`, `backend/tests/helpers/db.js`.
- Novos (untracked): `backend/scripts/` (com `postgres-test.mjs`), `backend/tests/unit/config-guard.test.js`, `backend/tests/unit/postgres-test-script.test.js`, `docs/AMBIENTE-DE-TESTES.md`, `docs/RELATORIO-AUDITORIA-TECNICA-FINAL.md`, este relatório.
- `git diff --check` sem erros (apenas avisos `LF→CRLF` por `core.autocrlf=true`).
- `main` continua **sem upstream** (BAIXO-07, não configurado por instrução).
- Nenhum commit, push, merge ou deploy realizado.

## 9. Pendências

- **BAIXO-06:** `trust` em loopback e role `ciclo_app` superusuário. Documentado em `docs/AMBIENTE-DE-TESTES.md`; requer backup e janela de manutenção para endurecer.
- **BAIXO-07:** `main` sem upstream — configuração deliberadamente não alterada.
- Nenhuma outra pendência funcional: MÉDIO-01, MÉDIO-02 e os demais baixos foram corrigidos e comprovados.

## 10. Parecer

**APROVADO COM PENDÊNCIAS DOCUMENTADAS.**

As duas falhas MÉDIAS foram corrigidas na causa: o guard valida o destino efetivo pelo mesmo parser do driver e recusa qualquer query string; o script de controle tem diretório/host/porta fixos, valida pertencimento ao projeto e confirma PID/diretório/porta antes de agir. Os baixos 03, 04, 05 e 08 foram corrigidos; 06 e 07 permanecem documentados sem alteração, conforme as regras.

Evidência objetiva: 89/89 testes aprovados, bloqueios de host remoto/porta 5432/bancos `ciclo` e `postgres`/queries maliciosas comprovados, `PGDATA_TEST`/`PGPORT_TEST` sem efeito, banco dev `ciclo` com as mesmas 6/5/3 linhas antes e depois, serviço global `Stopped` e nada em 5432. Custo R$ 0,00. Nenhum commit ou push foi feito — aguardando autorização.
