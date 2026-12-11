# Relatório de Auditoria Técnica Final — Ambiente de Testes do CICLO

- **Data:** 11/12/2026
- **Projeto:** `C:\Users\Lenovo Inc\Documents\CICLO`
- **Backend:** `C:\Users\Lenovo Inc\Documents\CICLO\backend`
- **Natureza:** auditoria independente, exclusivamente de leitura
- **Único arquivo criado:** este relatório (autorizado no item 8 da tarefa)

---

## 1. Escopo e metodologia

Foram auditadas as cinco alterações que corrigiram o ambiente de testes:

1. `backend/package.json`
2. `backend/src/config/index.js`
3. `backend/src/shared/db.js`
4. `backend/tests/helpers/db.js`
5. `backend/scripts/postgres-test.mjs`

Também foi verificada, sem exibir conteúdo sensível, a remoção dos BOMs UTF-8 de `backend/.env` e `backend/.env.test` (arquivos locais ignorados pelo Git).

**Método:** comparação com o commit atual (`git diff`), leitura integral dos arquivos, análise estática com `node --check`, validação do JSON do `package.json`, consultas somente-leitura ao PostgreSQL (`SELECT`/`SHOW`), verificação de listeners e serviços do Windows, `git status`, `git diff --check`, `git ls-remote`, `git check-ignore` e inspeção do histórico Git.

**Não foram executados**, conforme as regras: testes unitários ou de integração, migrações, `TRUNCATE`/`DELETE`/`DROP`, início ou parada de PostgreSQL, `npm install`, commit, push ou qualquer escrita no repositório. A validação funcional de 64/64 e `/api/health` é evidência histórica registrada na sessão anterior; nesta auditoria ela não foi reexecutada.

**Limitação declarada:** por ser auditoria estática, o comportamento em execução foi confrontado com o código e com o estado atual do cluster, não com uma nova execução da suíte.

---

## 2. Versões identificadas

| Item | Versão / valor |
|---|---|
| Node.js | `v22.23.1` |
| npm | `10.9.8` |
| PostgreSQL (binários) | `18.7` (`postgres`, `pg_ctl`) |
| pg (driver) | `8.23.1` |
| pg-connection-string | `2.14.1` |
| Sistema | Windows, caminhos com espaços (`Lenovo Inc`, `Program Files`) |
| Serviço global | `postgresql-x64-18` — `Stopped` / `Automatic` |

Observação: o campo `engines.node` do `package.json` declara `>=26.0.0`, embora o ambiente validado seja Node 22 (achado BAIXO-05).

---

## 3. Análise individual dos cinco arquivos

### 3.1 `backend/package.json`

Diff: 6 linhas adicionadas, 3 removidas. Nenhuma dependência foi adicionada ou alterada (seguem `argon2 0.45.2`, `express 5.3.0`, `pg 8.23.1`).

| Script | Conteúdo | Avaliação |
|---|---|---|
| `test` | `node --env-file=.env.test --test --test-concurrency=1 "tests/unit/*.test.js" "tests/integration/*.test.js"` | Correto para Node 22; globs explícitos; carrega `.env.test` com falha dura se ausente |
| `test:unit` | `node --test "tests/unit/*.test.js"` | Correto; não carrega `.env` (testes unitários não dependem de banco) |
| `test:integration` | `node --env-file=.env.test --test --test-concurrency=1 "tests/integration/*.test.js"` | Correto; separação preservada |
| `db:test:start` | `node scripts/postgres-test.mjs start` | Caminho relativo correto (npm usa o diretório do pacote) |
| `db:test:stop` | `node scripts/postgres-test.mjs stop` | Idem |
| `db:test:status` | `node scripts/postgres-test.mjs status` | Idem |

- Os globs casam exatamente **8 arquivos**: 2 unitários (`security.test.js`, `validate.test.js`) e 6 de integração (`auth`, `db-integrity`, `jobs`, `payments-webhooks`, `plans-customers`, `subscriptions`).
- A separação unitário / integração / completa foi preservada.
- `--test-concurrency=1` permanece, o que é obrigatório para testes que compartilham o mesmo banco.
- Não há scripts conflitantes ou perigosos; os scripts `dev`, `start`, `migrate`, `seed`, `admin` e `worker` não foram alterados.
- JSON válido (verificado por parse).

**Achado BAIXO-05:** `engines.node` continua `>=26.0.0` (pré-existente, fora do diff), divergindo do Node 22.23.1 usado e validado. Não impede a execução, mas gera aviso `EBADENGINE` e documenta um requisito falso.

**Conclusão do arquivo:** correto e seguro; ressalva apenas documental (BAIXO-05).

### 3.2 `backend/src/config/index.js`

Diff: 50 linhas adicionadas, nenhuma removida.

- **Validação de `NODE_ENV`:** mantida em `AMBIENTES` (`development`, `test`, `production`), com erro para valor inválido. A remoção do BOM em `.env.test` foi o que permitiu `NODE_ENV=test` chegar efetivamente ao processo.
- **`validarBancoDeTeste()`** exige:
  - `config.ambiente === "test"` (bloqueia execução destrutiva fora de teste);
  - protocolo `postgres`/`postgresql`;
  - hostname em `127.0.0.1`, `localhost`, `::1`, `[::1]`;
  - porta diferente de 5432 e exatamente 5433;
  - banco exatamente `ciclo_test`.
- **Mensagens de erro:** interpolam apenas hostname, porta e nome do banco. Não expõem usuário, senha, URL completa ou query string.
- **Integração:** `validarConfiguracao()` chama o guard quando `config.teste`; `validarConfiguracao()` é invocado em `src/server.js:7` e em `criarApp()` (`src/app.js:31`), além de `shared/db.js` e `tests/helpers/db.js`. Há três barreiras independentes.
- **Desenvolvimento e produção:** o guard só executa em `NODE_ENV=test`; nenhuma regra existente de dev/produção foi enfraquecida.
- **Contorno por configuração incorreta (achado MÉDIO-01):** o guard analisa `new URL(databaseUrl)`, mas o driver `pg` usa `pg-connection-string`, que copia **todos** os query params para a configuração e dá precedência a `host` e `port` sobre a autoridade da URL. Uma URL como `postgresql://u:p@127.0.0.1:5433/ciclo_test?host=remoto&port=5432` passa no guard e o `pg` conectaria em `remoto:5432`. Evidência no item 7.

**Conclusão do arquivo:** lógica correta e mensagens seguras; ressalva MÉDIA de robustez contra query params (MÉDIO-01).

### 3.3 `backend/src/shared/db.js`

Diff: 7 linhas adicionadas, 1 removida.

- O guard é executado **no import**, antes de `new Pool(...)` (linhas 8–10 versus 15–21). Se a URL de teste for inválida, o pool sequer é criado.
- `shared/db.js` é o **único** ponto de criação de `Pool` no backend (verificado por busca em `src`), então não há caminho alternativo de conexão.
- Em desenvolvimento/produção (`config.teste === false`) o comportamento é idêntico ao anterior; nenhuma checagem extra é feita.
- `pool.on("error")` registra somente `erro.message`, sem connection string ou credenciais.
- `fecharPool()` continua chamando `pool.end()`, sem alteração.

**Conclusão do arquivo:** APROVADO.

### 3.4 `backend/tests/helpers/db.js`

Diff: 4 linhas adicionadas.

- `validarBancoDeTeste()` é chamado **antes** de `ALTER TABLE ... DISABLE TRIGGER` e do `TRUNCATE`; portanto antes de qualquer operação destrutiva.
- Todos os seis testes de integração chamam `limparBanco()` em `beforeEach` (verificado arquivo a arquivo). Não há escrita em `before`/`after`, então o guard é a primeira operação de banco de cada teste.
- O trigger `auditoria_sem_truncate` é reabilitado em `finally`, inclusive quando o `TRUNCATE` falha.
- **Achado BAIXO-04:** o par DISABLE/TRUNCATE/ENABLE não é atômico. Se o processo morrer entre o DISABLE e o ENABLE, o trigger fica desabilitado até a próxima execução (que o reabilita ao final); se o `TRUNCATE` falhar e o ENABLE também falhar, o erro de ENABLE mascara o erro original. Como o banco é descartável e exclusivo, o impacto é limitado.
- Não há risco de inconsistência persistente para os dados: o banco de teste é limpo por definição.

**Conclusão do arquivo:** correto; ressalva BAIXA de atomicidade (BAIXO-04).

### 3.5 `backend/scripts/postgres-test.mjs`

82 linhas, arquivo novo, sem dependências externas.

- **Alvo padrão:** `<raiz do projeto>/.pgdata` (calculado a partir da localização do próprio script), porta `5433`, host fixo `127.0.0.1`.
- **`start`:** verifica `pg_ctl status`; se parado, inicia com `-D <dataDir> -l <dataDir>/server.log -o "-p 5433 -h 127.0.0.1"`.
- **`stop`:** `pg_ctl -D <dataDir> -m fast stop`.
- **`status`:** `pg_ctl -D <dataDir> status`.
- **Proteção contra cluster errado:** exige `PG_VERSION` no diretório antes de qualquer ação e nunca usa `net stop`/serviço do Windows, portanto não toca no serviço global.
- **Windows/caminhos com espaços:** usa `spawnSync` com array de argumentos (sem shell), o que trata corretamente `C:\Program Files\...` e `...\Lenovo Inc\...`. O fluxo start/stop/status foi exercitado na sessão anterior com sucesso nesses caminhos.
- **PID antigo/processo inexistente:** `pg_ctl status` decide; `start` com `postmaster.pid` obsoleto apenas emite aviso e inicia (comportamento observado anteriormente).
- **Risco de encerrar outro cluster (achado MÉDIO-02):** `PGDATA_TEST` (linha 13) e `PGPORT_TEST` (linha 14) permitem apontar o script para **qualquer** diretório de dados e **qualquer** porta, sem validar que o alvo está dentro do projeto. Com `PGDATA_TEST` apontando para outro cluster válido, `stop` encerraria esse cluster; com `PGPORT_TEST=5432`, o cluster do CICLO subiria na porta proibida.
- **Achado BAIXO-03:** `start` considera "ativo" qualquer servidor rodando naquele data dir. Como `postgresql.conf` **não define `port`** (padrão 5432) e a porta 5433 vem apenas de `postmaster.opts`, um start manual fora do script poderia rodar em 5432 e o script informaria erroneamente "ativo em 127.0.0.1:5433".
- Não há timeout em `spawnSync`; em falha anormal do `pg_ctl` o comando pode demorar. Observação cosmética, não classificada.

**Conclusão do arquivo:** funcional e útil; ressalvas MÉDIA (MÉDIO-02) e BAIXA (BAIXO-03).

---

## 4. Análise de segurança

| Verificação | Resultado | Evidência |
|---|---|---|
| Testes destrutivos podem atingir o banco `ciclo` (dev)? | **Não** no fluxo suportado | Guard exige `ciclo_test`; testado na sessão anterior (bloqueado); `limparBanco` valida antes do TRUNCATE |
| Conexão com a porta 5432? | **Bloqueada** pela URL, exceto bypass MÉDIO-01 | Guard rejeita `:5432`; query `?port=5432` contorna (item 7) |
| Conexão com host remoto? | **Bloqueada** pela URL, exceto bypass MÉDIO-01 | Whitelist de loopback; query `?host=` contorna |
| Segredos em logs? | **Não identificados** | Guard e logs usam apenas `erro.message`; nenhuma URL/credencial é impressa |
| `.env`, `.env.test`, `.pgdata`, `.tmp`, `.local-outbox` ignorados? | **Sim** | `git check-ignore` confirmou cada caminho |
| Credenciais no histórico Git? | **Não** | Nenhum commit adicionou `.env`, `.env.test`, `.pgdata` ou outbox; histórico só contém os `.example` |
| Segredos reais em arquivos rastreados? | **Não** | Únicas URLs com credenciais e segredos longos estão nos dois `.example`, com valores-fictícios/placeholder |
| Chaves privadas/certificados rastreados? | **Não** | Busca por `BEGIN ... PRIVATE KEY` sem resultados |
| Arquivos temporários/backups no conteúdo do GitHub? | **Não** | `.tmp/`, `*.log`, `.pgdata/`, outbox ignorados e não rastreados |
| Dependências ou serviços pagos? | **Nenhum** | Dependências inalteradas; nenhuma contratação; custo R$ 0,00 |
| Regras de segurança existentes preservadas? | **Sim** | Argon2id, CSP, CSRF, rate limit, MFA, HMAC e validações não foram tocados |

**Achado BAIXO-06 (pré-existente):** o cluster de teste usa `trust` em loopback e o role `ciclo_app` é **superusuário**. Não há exposição de rede, mas qualquer processo local pode conectar sem senha como superusuário. Recomendação: `scram-sha-256` e role de aplicação sem `SUPERUSER`.

**BOMs UTF-8:** comparação byte a byte com os backups mostrou que `.env` e `.env.test` perderam exatamente os 3 bytes do BOM; o restante do conteúdo é idêntico. Nenhum segredo foi exibido nesta auditoria.

---

## 5. Análise do isolamento do PostgreSQL

Consultas somente-leitura ao cluster em execução:

| Item | Valor |
|---|---|
| `data_directory` | `C:/Users/Lenovo Inc/Documents/CICLO/.pgdata` |
| `port` | `5433` |
| `listen_addresses` | `127.0.0.1` |
| Bancos | `ciclo`, `ciclo_test`, `postgres`, `template0`, `template1` |
| Roles não-internos | apenas `ciclo_app` (`rolsuper=t`, `rolcreatedb=t`, `rolcanlogin=t`) |
| `pg_hba.conf` efetivo | `trust` restrito a `local`, `127.0.0.1/32` e `::1/128` |
| `postmaster.opts` | `postgres.exe -D C:/.../CICLO/.pgdata -p 5433 -h 127.0.0.1` |
| Listener | somente `127.0.0.1:5433` (PID 14364); nada em 5432 |
| Serviço global | `postgresql-x64-18` `Stopped`/`Automatic`, intocado |
| `ciclo_test` | 12 tabelas, 5 migrações, `usuarios=0`, trigger `auditoria_sem_truncate` habilitado (`tgenable=O`) |

- O cluster é dedicado ao projeto, com bancos separados para desenvolvimento (`ciclo`) e teste (`ciclo_test`), o que atende ao isolamento exigido.
- Não há banco de outro projeto no cluster.
- O caminho é `.pgdata` na raiz do projeto e não `backend/.local/postgres-test` (sugestão da tarefa anterior). A decisão foi reutilizar um cluster **já existente e comprovadamente exclusivo**, sem criar nem reinicializar nada — o que é mais seguro do que uma nova instância.
- O estado pós-testes está consistente: banco limpo, trigger habilitado, migrações verificadas.

---

## 6. Análise do Git e GitHub

| Verificação | Resultado |
|---|---|
| Branch atual | `main` |
| Commit atual | `1c8886e6e11952ed237183caa7c8efabb129da4a` — `chore: finaliza ajustes visuais e tratamento de inicialização do CICLO` |
| Remoto | `https://github.com/Leandrodev7/CICLO.git` (correto) |
| `main` local × `origin/main` | Idênticos (`1c8886e…`) — sem divergência |
| `origin/HEAD` | `origin/main` |
| Branch de arquivo | `origin/archive/macchina-engine-content-2026-12-11` = `d1c2e0e` (preservado no remoto, sem mistura com `main`) |
| MACCHINA no conteúdo atual | Nenhuma ocorrência em `main` (busca por nome e conteúdo) |
| Working tree | 4 arquivos modificados + 1 arquivo novo, todos da tarefa |
| Staged | Nada (`git diff --cached` vazio) |
| Whitespace | `git diff --check` sem erros |
| Upstream de `main` | **Não configurado** (BAIXO-07) |
| Arquivos sensíveis rastreados | Nenhum (apenas `.env.example` e `.env.test.example`) |
| `backend/scripts/` | Diretório novo contendo apenas `postgres-test.mjs`, não ignorado (deve ser commitado) |

Alterações pendentes (não commitadas, como esperado):

```
 M backend/package.json                        (+6 −3)
 M backend/src/config/index.js                 (+50 −0)
 M backend/src/shared/db.js                    (+7 −1)
 M backend/tests/helpers/db.js                 (+4 −0)
?? backend/scripts/postgres-test.mjs           (82 linhas, novo)
```

Observações Git:
- `core.autocrlf=true`; o Git emite aviso “LF will be replaced by CRLF” apenas na leitura, mas o conteúdo dos blobs é normalizado. `git diff --check` passou.
- Existe um diretório `scripts/` **vazio** na raiz do projeto, não rastreado e invisível ao Git. Inofensivo; pode ser removido manualmente, se desejado (não é achado).
- O histórico remoto contém commits antigos do MACCHINA apenas no branch de arquivo; o `main` do CICLO está limpo.

---

## 7. Problemas encontrados e evidências

### MÉDIO-01 — Guard pode ser contornado por query params da `DATABASE_URL`

**Arquivo:** `backend/src/config/index.js` (linhas 91–124)

**Evidência (execução somente-leitura, sem conexão):**

```
$ node -e "const p=require('pg-connection-string'); ..."
port=5432 => {"host":"127.0.0.1","port":"5432","database":"ciclo_test"}
host=remoto => {"host":"remoto","port":"5433","database":"ciclo_test"}

$ node --env-file=.env.test -e "... validarBancoDeTeste(url com ?port=5432) ..."
port=5432 => PERMITIDO
host=remoto => PERMITIDO
```

Causa: `pg-connection-string` copia todos os `searchParams` para a configuração e só aplica host/porta da URL quando esses campos não vieram da query string (`index.js` do pacote, linhas 39–67). O guard valida apenas `new URL()`, que mantém a autoridade original.

**Impacto:** uma URL malformada/deliberada pode fazer os testes conectarem em host remoto ou na porta 5432, anulando a proteção. Não há caso desse tipo no `.env.test` atual.

**Correção sugerida (não executada):** rejeitar `url.search` não vazio, ou validar o resultado de `pg-connection-string.parse()` (host, porta e database efetivos) em vez da URL crua. Alternativa: permitir apenas uma lista fechada de parâmetros (`sslmode`, etc.).

### MÉDIO-02 — Script de controle aceita alvos arbitrários via variáveis de ambiente

**Arquivo:** `backend/scripts/postgres-test.mjs` (linhas 13–14)

**Evidência:** `const dataDir = process.env.PGDATA_TEST ?? path.join(raizProjeto, ".pgdata");` e `const porta = process.env.PGPORT_TEST ?? "5433";`. Não há verificação de que `dataDir` pertence ao projeto nem de que a porta é 5433.

**Impacto:** com `PGDATA_TEST` apontando para outro cluster válido, `stop` encerraria esse cluster; com `PGPORT_TEST=5432`, o cluster subiria na porta proibida. Exige configuração explícita, mas contradiz os invariantes declarados no próprio script.

**Correção sugerida:** remover os overrides ou validar `path.resolve(dataDir)` contido na raiz do projeto e exigir porta fixa `5433`; opcionalmente aceitar `PG_BIN` apenas para localizar binários.

### BAIXO-03 — `status`/`start` não comprovam a porta efetiva

**Arquivo:** `backend/scripts/postgres-test.mjs` (linhas 55–60, 77–78)

**Evidência:** `postgresql.conf` do cluster não contém diretiva `port` (portanto padrão 5432); a porta 5433 existe apenas em `postmaster.opts` (`-p 5433`). `pg_ctl status` retorna 0 para servidor ativo em qualquer porta.

**Impacto:** mensagem “já está ativo em 127.0.0.1:5433” pode ser falsa; um start manual fora do script pode ocupar 5432.

**Correção sugerida:** consultar `SHOW port`/`listen_addresses` via `psql` ou ler `postmaster.opts`; e/ou fixar `port = 5433` no `postgresql.conf` do cluster.

### BAIXO-04 — Reabilitação do trigger não é atômica

**Arquivo:** `backend/tests/helpers/db.js` (linhas 10–29)

**Evidência:** DISABLE, TRUNCATE e ENABLE são comandos separados; o ENABLE está em `finally`.

**Impacto:** queda abrupta do processo entre DISABLE e ENABLE deixa o trigger desabilitado até a próxima execução; falha dupla mascara o erro original. Impacto limitado ao banco descartável.

**Correção sugerida:** envolver DISABLE + TRUNCATE + ENABLE em uma única transação (as três operações são transacionais no PostgreSQL), garantindo rollback do estado do trigger.

### BAIXO-05 — `engines.node` incompatível com o ambiente validado

**Arquivo:** `backend/package.json` (linha 8)

**Evidência:** `"node": ">=26.0.0"` no HEAD e no working tree; ambiente real `v22.23.1`.

**Impacto:** aviso `EBADENGINE` no npm e requisito documentado incorreto; pré-existente, fora do diff.

**Correção sugerida:** declarar `>=22` (ou a mínima realmente suportada) e validar a suíte nessa versão.

### BAIXO-06 — Autenticação `trust` e role superusuário no cluster de teste

**Arquivo:** configuração do cluster (`.pgdata/pg_hba.conf`), não alterada pela tarefa

**Evidência:** `host all all 127.0.0.1/32 trust`; `ciclo_app | rolsuper=t`.

**Impacto:** qualquer processo local conecta sem senha como superusuário. Sem exposição de rede; risco local.

**Correção sugerida:** `scram-sha-256` para conexões locais e role de aplicação sem `SUPERUSER`/`CREATEDB`, mantendo um role administrativo separado.

### BAIXO-07 — `main` sem upstream configurado

**Evidência:** `git rev-parse --abbrev-ref 'main@{upstream}'` → `fatal: no upstream configured`; `branch.main.*` vazio.

**Impacto:** `git pull`/`git push` sem argumentos falham; não afeta o conteúdo nem a publicação via comando explícito.

**Correção sugerida:** `git branch --set-upstream-to=origin/main main` (fora do escopo desta auditoria).

### BAIXO-08 — Falta documentação de bootstrap do cluster de testes

**Evidência:** não há `README`; `.env.test.example` orienta a copiar o arquivo, mas não menciona `npm run db:test:start` nem que `.pgdata` é local/ignorado. Um clone novo não consegue rodar testes sem criar o cluster manualmente.

**Impacto:** onboarding/reprodutibilidade; não afeta a máquina atual.

**Correção sugerida:** documentar em `README`/`.env.test.example` o fluxo `db:test:start` → `migrate:test` → `npm test`, incluindo criação do cluster/role/banco para novos ambientes.

### Observações sem classificação

- `.pgdata` na raiz em vez de `backend/.local/postgres-test`: decisão segura, pois reaproveita cluster já existente e exclusivo.
- Guard fixa 5433/`ciclo_test` por design (requisito da tarefa); reduz portabilidade para CI, mas é intencional.
- `spawnSync` sem timeout no script de controle: melhoria cosmética.

Nenhum achado **CRÍTICO** ou **ALTO** foi identificado.

---

## 8. Classificação dos achados

| ID | Severidade | Arquivo | Resumo |
|---|---|---|---|
| MÉDIO-01 | MÉDIO | `src/config/index.js` | Bypass do guard via `?host=`/`?port=` na `DATABASE_URL` |
| MÉDIO-02 | MÉDIO | `scripts/postgres-test.mjs` | `PGDATA_TEST`/`PGPORT_TEST` permitem alvo/porta arbitrários |
| BAIXO-03 | BAIXO | `scripts/postgres-test.mjs` | `status` não comprova porta efetiva; mensagem pode ser falsa |
| BAIXO-04 | BAIXO | `tests/helpers/db.js` | DISABLE/TRUNCATE/ENABLE não atômicos |
| BAIXO-05 | BAIXO | `package.json` | `engines.node >=26` vs Node 22 (pré-existente) |
| BAIXO-06 | BAIXO | cluster `.pgdata` | `trust` em loopback + role superusuário (pré-existente) |
| BAIXO-07 | BAIXO | Git | `main` sem upstream |
| BAIXO-08 | BAIXO | docs | Falta instruções de bootstrap do cluster de testes |

**CRÍTICO:** 0 · **ALTO:** 0 · **MÉDIO:** 2 · **BAIXO:** 6

---

## 9. Hashes SHA-256 dos cinco arquivos auditados

| Arquivo | SHA-256 |
|---|---|
| `backend/package.json` | `49F8C7030FBC451BBE153940AE905744521EC19F7AA8A9D9FA1451EA4532AC02` |
| `backend/src/config/index.js` | `D4B1B05416D80C1DB3D573D8494382534D6CCEAC6A8F015BB60E548282B97C05` |
| `backend/src/shared/db.js` | `DBC7C200826BF85483A23FA742B61666AE187E18982E1B9E41A8415A45BBC82E` |
| `backend/tests/helpers/db.js` | `16FD6EA59B6722274A5299235A840ACEAB15B17C3159A553B1F29331D329D83B` |
| `backend/scripts/postgres-test.mjs` | `305D17997AF2490AE547289348FD540F3BD96A43BA938C6AEFC042BCF3E327FA` |

---

## 10. Parecer final

**APROVADO COM RESSALVAS.**

As cinco alterações resolvem as causas reais do bloqueio (cluster dedicado parado, BOM UTF-8 mascarando `NODE_ENV=test` e descoberta de testes incompatível com Node 22), preservam o comportamento de desenvolvimento/produção, não expõem segredos, não adicionam dependências nem custos e não misturam conteúdo do MACCHINA ENGINE. O estado do Git está limpo quanto a arquivos indevidos: nada staged, apenas as cinco alterações esperadas.

As duas ressalvas MÉDIAS (MÉDIO-01 e MÉDIO-02) são falhas de robustez dos mecanismos de proteção e podem ser corrigidas com mudanças pequenas e localizadas. Nenhuma delas se manifesta com a configuração atual do projeto, e não há achados CRÍTICOS ou ALTOS. Recomenda-se corrigi-las antes da publicação ou registrar explicitamente a aceitação do risco; as ressalvas BAIXAS podem ser tratadas em seguida.

**Nenhuma correção foi executada. Nenhum commit ou push foi feito. Aguardando autorização.**
