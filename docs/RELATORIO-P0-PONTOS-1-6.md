# Relatório consolidado — Pontos 1 a 6 e auditoria P0

- **Data:** 12/12/2026 (execução) / 13/12/2026 (UTC dos testes)
- **Projeto:** raiz do repositório CICLO
- **Branch:** `p0-ciclo` (HEAD `637ffbf7f18b88038441b76b13b1eb451e957814`, inalterado)
- **`main` local e `origin/main`:** `39f0df255c13d7dbf242fd776b9c407dde180d23` (intacta)
- **Custo:** R$ 0,00 — nenhuma dependência nova, nenhum serviço pago, nenhum acesso à produção
- **Git:** nada commitado, nada em staged, nenhum stash criado

Este documento consolida as rodadas de correção: Pontos 1–3 (TLS, dinheiro),
Pontos 4–6 (documento, allowlist de webhook, teto global de login) e as
correções A-01 a A-04 encontradas na auditoria geral.

## 1. Estado inicial e preservação

Antes de cada rodada foram registrados:

- branch, HEAD, `main`, `origin/main`, quantidade de arquivos staged e stashes;
- hashes SHA-256 dos arquivos a alterar;
- backups com manifesto de integridade em `C:\tmp`.

Backups verificados nesta rodada (recomputação de todos os hashes):

| Diretório | Arquivos no manifesto | Hashes OK | Divergências | SHA-256 do manifesto |
|---|---:|---:|---:|---|
| `C:\tmp\CICLO-backup-final-20261212-230443` | 406 | 406 | 0 | `011DFE6CEAEBD47F863D559FB4ACE62000A9D358992DC733CCC75A65B3BE9EE9` |
| `C:\tmp\CICLO-snapshot-rodada3-20261212-232858` | 374 | 374 | 0 | `226677AB1F6F2714EA7A09912E63C7CFE039252EE1475FFAEE5968B2BD85D5EF` |

Um snapshot adicional do estado final é gerado ao término da rodada (caminho e
hash informados na entrega), depois deste documento.

O snapshot da rodada 3 serviu como referência "antes" para provar que as
alterações dos Pontos 4–6 foram apenas as descritas abaixo (nenhum trabalho
preexistente foi sobrescrito).

Arquivos do P1-A/frontend preservados byte a byte (hash atual = hash inicial):

```
24B7834CDEAB0BE1CC409AD41D3CC3A54DFF7720DFC099D3390DAD27DF244B30  frontend/assets/css/styles.css
527A76E4E87679BE6CFE704430ADF7F6D2A8DD9C41016EC8303AB4F01F5D2491  frontend/redefinir-senha.html
6E8AB65781B90FCE0FFDC5560E5221FBD1ED89E4258F8E4FB06EC91B58ED6AA7  frontend/verificar-email.html
27FCB78416287633481FF14E69C553DAEE85405C231554354909CA8ACCC0C7AD  backend/src/shared/mailer.js
FCE345A9DCBFB1B0717ACE9D8A499ABC7208EACC48BC6C1E81E393333F4FBD46  backend/src/modules/authentication/service.js
7FB34CF0DE2A9F1302593B5329FC381E4A151C9470006547F23CC582B52DFC4E  backend/tests/integration/p1a-tokens.test.js
7BE7E85406D9AA1937EA86BAC59937866E73E07C76FCA3CB7A34E9388CC95767  backend/tests/unit/mailer-ambiente.test.js
```

`backend/src/modules/authentication/routes.js` foi o único arquivo do P1-A
tocado, de forma cirúrgica e autorizada pelo Ponto 6: apenas 2 imports e o
bloco de 6 linhas do atraso progressivo. Diff contra o snapshot da rodada 3:

```diff
@@ import {
+  aplicarAtrasoLogin,
+  atrasoProgressivoLogin,
   criarLimitador,
   podeTentarLogin,
   registrarFalhaLogin,
+  registrarTentativaLoginGlobal,
   limparFalhasLogin,
@@ rotasAutenticacao.post("/login", limitarLoginPorIp, async (req, res) => {
   const senhaInformada = typeof corpo.senha === "string" ? corpo.senha : "";

+  // Teto global suave por conta (todos os IPs somados): atrasa de forma
+  // progressiva, mas nunca bloqueia a conta. Aplicado antes de qualquer
+  // decisao para nao revelar se o e-mail existe.
+  const tentativasGlobais = await registrarTentativaLoginGlobal(dadosEmail);
+  await aplicarAtrasoLogin(atrasoProgressivoLogin(tentativasGlobais));
+
   const estado = await podeTentarLogin(dadosEmail, req.ip);
```

## 2. Pontos 1 e 2 — TLS estrito na conexão com o banco

**Implementação**

- `backend/src/shared/tls-db.js`: exige `sslmode=verify-full` em produção e
  monta `ssl: { rejectUnauthorized: true }`; recusa `require`, `prefer`,
  `disable`, `verify-ca` e ausência de `sslmode`.
- `backend/src/shared/db.js`: aplica a validação **antes** dos checks de
  provedor e antes de criar o pool.

**Evidência**

- Integração real no cluster descartável `127.0.0.1:5433/ciclo_test` com
  certificado autoassinado: aceita `verify-full` com SAN correto, rejeita
  certificado não confiável e rejeita hostname incorreto.
- Testes: `tests/unit/db-ssl-config.test.js` e os três testes de integração TLS
  (`inicializacao em producao recusa sslmode inseguro ou ausente`,
  `inicializacao em producao aceita verify-full...`, `pg rejeita certificado
  nao confiavel`, `pg rejeita hostname incorreto`, `db.js em producao usa ssl
  explicito...`).
- Suíte com TLS habilitado: **222/222 passando, 0 pulados**.

## 3. Ponto 3 — dinheiro em centavos, sem arredondamento silencioso

**Backend**

- `backend/src/shared/money.js`: conversão decimal textual estrita para
  centavos com `BigInt`, sem `Math.round(n * 100)`, com limite
  `Number.MAX_SAFE_INTEGER`; formatação sem float.
- `backend/src/modules/payments/valores.js`: extrai e valida o valor informado
  pelo provedor; divergência vira `valor_divergente` (evento `ignored`).
- `backend/src/modules/payments/events.js`: chama `validarValorDoEvento` antes
  de aplicar a transição.
- `simulator/provider.js` + `payments/service.js`: o simulador passou a enviar
  `valor_centavos` inteiro no evento, exercitando a validação de ponta a ponta.

**Frontend**

- `frontend/assets/js/api.js`: `paraCentavos()` reescrita com `BigInt` e
  gramática fechada; aceita `49,90`, `49.90`, `49,9`, `49`; aceita milhar só
  quando inequívoco (`1.234,56`, `1,234.56`, `12.345.678,90`); recusa
  `49,900`, `1.234`/`1,234` (ambíguos), negativos, `1e3`, `0x10`, `R$ 49,90`,
  objetos, arrays, booleanos e valores acima do limite seguro.
- `deCentavos()` usa aritmética inteira; `formatarMoeda()` devolve `—` para
  valores inválidos (nunca `R$ NaN`).
- Nenhuma ocorrência executável de `Math.round(... * 100)` no repositório; a
  única menção é o comentário explicativo em `shared/money.js`.

**Evidência**

- `tests/unit/money.test.js`, `tests/unit/frontend-para-centavos.test.js`
  (9 testes, incluindo ida-e-volta até `MAX_SAFE_INTEGER`) e os testes de
  `payment-provider-guard`.

## 4. Ponto 4 — CPF/CNPJ mascarado conforme o tamanho

**Implementação**

- Novo `backend/src/shared/documento.js`:
  - `tipoDocumento`: 11 dígitos → `cpf`; 14 → `cnpj`; outro tamanho → `null`.
  - `formatarDocumento`: `123.456.789-01` / `12.345.678/0001-95`.
  - `mascararDocumento`: CPF → `***.***.***-01`; CNPJ → `**.***.***/****-95`;
    tamanho inválido → `null` (nunca devolve o valor cru).
  - Não valida dígitos verificadores: o seed usa documentos fictícios
    (`000.000.000-00`); o objetivo é nunca aplicar máscara de CPF a CNPJ.
- `customers/service.js`: `obterClienteAdmin` devolve `documento` mascarado.
- O titular continua vendo o documento completo em `/api/auth/me`
  (`authentication/service.js` → `obterPerfil`, inalterado).
- A listagem administrativa não seleciona `documento`.

**Evidência**

- `tests/unit/documento.test.js` — 8 testes (tipo por tamanho, formatação,
  máscara de CPF/CNPJ, tamanho inválido, garantia de que só os 2 últimos
  dígitos aparecem).
- `tests/integration/plans-customers.test.js` — novo teste
  “documento e mascarado na ficha admin e integral para o titular”:
  CPF e CNPJ mascarados na ficha admin; documento completo para o titular;
  listagem sem o campo.

## 5. Ponto 5 — allowlist de payload de webhook

**Implementação**

- `simulator/provider.js` → `selecionarPayload`: mantém somente `id`, `type`,
  `external_id`, `occurred_at`, `valor_centavos`.
- `asaas/provider.js` → `selecionarPayload`: mantém somente `id`, `event`,
  `payment.id`, `payment.value`.
- `webhooks/service.js` → `receberEvento`: valida o HMAC sobre os **bytes
  crus**, normaliza o evento e grava apenas `selecionarPayload(corpo)`. Se um
  provedor futuro não declarar a allowlist, o payload persistido é `{}`
  (falha fechado), nunca o corpo inteiro.
- Preservados: HMAC sobre `corpoBruto`, rejeição de assinatura inválida (401)
  antes de qualquer persistência, idempotência
  `UNIQUE (provedor, id_evento_externo)` com `ON CONFLICT DO NOTHING` e
  proteção contra replay (resposta `duplicado: true`, sem novo evento).

**Evidência**

- `tests/unit/webhook-payload.test.js` — 5 testes: allowlist do simulador e da
  Asaas, campos ausentes e garantia de que a normalização lê o corpo cru.
- `tests/integration/payments-webhooks.test.js` — novo teste
  “webhook persiste apenas a allowlist e mantem HMAC/replay”:
  - corpo com `customer`, `card` (número/CVV), documento, e-mail e `metadata`
    arbitrário;
  - payload persistido contém exatamente os 5 campos permitidos e nenhum
    trecho sensível (`4111`, `cvv`, `123.456.789-01`, `ana@exemplo.local`,
    `nao-persistir`);
  - replay idêntico → `duplicado: true`, 1 evento no banco, payload inalterado;
  - corpo adulterado com a assinatura antiga → 401, nada persistido.
- Testes preexistentes de assinatura inválida, duplicidade, concorrência e
  eventos fora de ordem continuam passando.

## 6. Ponto 6 — teto global suave no login

**Implementação**

- `config/index.js` — novas opções (com padrões, todas via ambiente):
  `LOGIN_TENTATIVAS_GLOBAIS=10`, `LOGIN_ATRASO_PASSO_MS=200`,
  `LOGIN_ATRASO_MAX_MS=2000`, `LOGIN_JANELA_GLOBAL_MS=3600000` (1 h).
- `shared/ratelimit.js`:
  - `chaveLoginGlobal(email)` → `login:global:<sha256(email normalizado)>`
    (o banco não guarda o e-mail em claro);
  - `registrarTentativaLoginGlobal(email)` → contador por conta somando todos
    os IPs na janela, **sem** `bloqueado_ate`;
  - `atrasoProgressivoLogin(contador)` → 0 até o limiar; depois
    `(contador - limiar) × passo`, limitado ao teto;
  - `aplicarAtrasoLogin(ms)` → `setTimeout` assíncrono (não bloqueia o event
    loop).
- `authentication/routes.js` → `POST /api/auth/login`: registra a tentativa
  global e aplica o atraso **antes** de qualquer decisão, para não revelar se
  o e-mail existe.
- Limites por conta (5 falhas) e por IP continuam intactos e com bloqueio
  próprio; o teto global **nunca bloqueia**.

**Evidência**

- `tests/unit/login-delay.test.js` — 5 testes: zero até o limiar, crescimento
  linear, teto, opções customizadas, chave com hash e `aplicarAtrasoLogin`.
- `tests/integration/auth.test.js` — novo teste
  “teto global suave atrasa login distribuido sem bloquear a conta”:
  - 12 logins corretos: todos **200**, sem `Retry-After`;
  - 11ª tentativa ≥ 150 ms e 12ª ≥ 300 ms (nominais 200/400 ms; soma ≥ 450 ms);
  - registro `login:global:<hash>` com `contador = 12` e
    `bloqueado_ate = NULL`;
  - 13ª tentativa continua autenticando (200) — sem 429/403 do teto global.
- O teste preexistente “forca bruta e bloqueada apos cinco falhas por conta”
  continua passando, provando que o bloqueio por conta foi mantido.

## 7. Auditoria geral — A-01 a A-04

| ID | Severidade | Problema | Correção | Evidência |
|---|---|---|---|---|
| A-01 | média | `?limite=abc` virava `NaN` no `LIMIT/OFFSET` e derrubava a listagem com 500 | `paginacao()` em `shared/validate.js`, aplicada em 5 rotas admin + rota do cliente; inválido → 422 `validacao` | teste de integração `paginacao invalida responde 422 em vez de erro 500` (5 rotas × 7 queries + rota cliente) |
| A-02 | média | `inteiroPositivo` aceitava coerção implícita (`[4900]`, `true`, `"1e3"`) | aceita apenas inteiro seguro ou string de dígitos | `tests/unit/validate.test.js` |
| A-03 | baixa | validação de valor não era exercitada no fluxo real do simulador | evento do simulador passa a carregar `valor_centavos` inteiro | `money.test.js` + integração de pagamentos |
| A-04 | baixa | formatação monetária degradava para `R$ NaN` | `formatarMoeda`/`deCentavos` com aritmética inteira e retorno seguro | `frontend-para-centavos.test.js` |

## 8. Evidências de execução

| Verificação | Resultado |
|---|---|
| `npm run migrate:test` no cluster isolado | `total: 6`, `aplicadas: []`, exit 0 |
| `npm run test:unit` isolado (sem `.env`) | **137 testes, 134 passando, 0 falhas, 3 pulados** |
| Testes específicos dos Pontos 4–6 (unitários) | **18/18 passando** |
| Testes específicos de integração (`auth`, `payments-webhooks`, `plans-customers`) | **33/33 passando** |
| Suíte completa **com TLS habilitado** | **222 testes, 222 passando, 0 falhas, 0 pulados**, 56,8 s |
| Suíte completa **após remover os artefatos TLS** | **222 testes, 219 passando, 0 falhas, 3 pulados**, 79,4 s |
| `node --check` em `src`, `tests`, `scripts` e `frontend/assets/js/api.js` | 0 falhas |
| `git diff --check` | exit 0 (sem erros; apenas avisos de normalização CRLF do Git no Windows) |
| `Math.round(... * 100)` executável no repositório | 0 |
| Cluster ao final | parado, sem `postgres.exe` apontando para `.pgdata` |

Os 3 testes pulados são exatamente os de TLS, que dependem de
`.pgdata/server.crt` e `ssl = on`; o motivo aparece no relatório do Node:
`SKIP certificado do cluster ausente (.pgdata/server.crt)`.

## 9. Ambiente `.pgdata` — verificação e limpeza

**Bancos encontrados** (cluster local em `127.0.0.1:5433`):

| Banco | Conteúdo |
|---|---|
| `ciclo` | dados locais de desenvolvimento/seed: 6 usuários, 5 clientes, 3 planos, 6 pagamentos, 3 assinaturas, 3 eventos, 20 registros de auditoria, 5 sessões, 3 tokens, 5 migrações |
| `ciclo_test` | vazio após a suíte (0 linhas em todas as tabelas), 6 migrações aplicadas |
| `postgres` | banco de sistema do PostgreSQL |

**Conclusão:** o `.pgdata` **não contém dados de produção**, mas contém a base
local `ciclo` de desenvolvimento (seed). Por isso **nada do banco foi
apagado**: apenas os artefatos temporários criados para os testes TLS foram
removidos, conforme autorizado:

- `server.crt` (SHA-256 `5559B1844F6CC8E13DCEA9AFB369F5228E95DF663CCDCC28EBC9CC0DC74ED019`)
- `server.key` (SHA-256 `29DB0466CF41E3C3518AB155106D55ED5268FD168A444F9C8F99E171234A827D`)
- linha `ssl = 'on'` de `postgresql.auto.conf`, removida via
  `ALTER SYSTEM RESET ssl` (método oficial, sem edição manual)

Preservados: `server.log`, `server.err.log`, todos os bancos, tabelas e dados.
Após a limpeza o cluster reiniciou normalmente com `SHOW ssl = off` e a suíte
fechou 219/222 + 3 SKIP.

## 10. Arquivos alterados nesta rodada (Pontos 4–6)

Diferença contra o snapshot do início da rodada:

| Arquivo | Alteração |
|---|---|
| `backend/src/shared/documento.js` | **novo** — tipo/formatar/mascarar |
| `backend/src/modules/customers/service.js` | +6/−1 — máscara na ficha admin |
| `backend/src/integrations/payments/simulator/provider.js` | +13 — allowlist |
| `backend/src/integrations/payments/asaas/provider.js` | +15 — allowlist |
| `backend/src/modules/webhooks/service.js` | +8/−1 — persiste allowlist (fail-closed) |
| `backend/src/shared/ratelimit.js` | +49 — contador global, atraso, aplicação |
| `backend/src/modules/authentication/routes.js` | +9 — imports + bloco do atraso (cirúrgico) |
| `backend/src/config/index.js` | +7 — quatro opções de ambiente |
| `backend/.env.example` | +9 — documentação das opções |
| `backend/tests/helpers/fixtures.js` | +4/−3 — `documento` opcional no cliente |
| `backend/tests/unit/documento.test.js` | **novo** — 8 testes |
| `backend/tests/unit/webhook-payload.test.js` | **novo** — 5 testes |
| `backend/tests/unit/login-delay.test.js` | **novo** — 5 testes |
| `backend/tests/integration/plans-customers.test.js` | +54 — mascaramento |
| `backend/tests/integration/payments-webhooks.test.js` | +80 — allowlist/HMAC/replay |
| `backend/tests/integration/auth.test.js` | +45 — atraso progressivo global |

Os Pontos 1–3 e A-01 a A-04 já estavam concluídos na rodada anterior; este
documento apenas consolida as evidências.

## 11. Pendências reais

1. **Testes TLS passam a SKIP no estado final.** Os artefatos foram removidos
   conforme solicitado. Para reexecutá-los: gerar um certificado com SAN
   `DNS:outro-host.invalid`, colocar `server.crt`/`server.key` em `.pgdata` e
   habilitar `ssl = on` (`ALTER SYSTEM SET ssl = on`). Documentado em
   `docs/AMBIENTE-DE-TESTES.md`.
2. **TLS contra CA pública/produção não foi testado** — proibido tocar em
   produção. Os testes negativos usam o cluster descartável.
3. **BAIXO-06 (preexistente):** `trust` em loopback e role `ciclo_app`
   superusuário no cluster local de testes. Sem exposição de rede; endurecer
   exige recriar o cluster.
4. **Calibragem do teto global:** os padrões (10 tentativas/h, 200 ms por
   passo, teto de 2 s) são conservadores e configuráveis por ambiente. Ajustar
   em produção é decisão de produto/operação, não bloqueio técnico.
5. **Nada commitado/pushado** — a `p0-ciclo` local permanece apenas com
   alterações de trabalho, aguardando decisão de commit.
