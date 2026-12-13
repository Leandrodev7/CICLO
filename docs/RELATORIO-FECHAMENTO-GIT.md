# Relatório de fechamento do Git — CICLO

- **Data:** 13/12/2026
- **Repositório:** `C:\Users\<usuario>\Documents\CICLO`
- **Branch:** `p0-ciclo`
- **HEAD:** `637ffbf7f18b88038441b76b13b1eb451e957814`
- **`main` e `origin/main`:** `39f0df255c13d7dbf242fd776b9c407dde180d23` (intactas)
- **Custo:** R$ 0,00
- **Escopo desta rodada:** auditoria e preparação. Nenhum staging, commit, push,
  merge ou deploy executado. Nenhum código alterado.

Este documento audita o material pendente e define exatamente o que deve
entrar no próximo commit. O repositório já possui 5 commits; este é o primeiro
commit após o fechamento do P0 — não o primeiro commit da história do
repositório.

## 1. Estado inicial e final

| Item | Início | Fim |
|---|---|---|
| Diretório | `C:\Users\<usuario>\Documents\CICLO` | idêntico |
| Repositório | `C:/Users/<usuario>/Documents/CICLO` | idêntico |
| Branch | `p0-ciclo` | `p0-ciclo` |
| HEAD | `637ffbf7f18b88038441b76b13b1eb451e957814` | idêntico |
| `main` | `39f0df255c13d7dbf242fd776b9c407dde180d23` | idêntico |
| `origin/main` | `39f0df255c13d7dbf242fd776b9c407dde180d23` | idêntico |
| `origin/p0-ciclo` | `637ffbf7f18b88038441b76b13b1eb451e957814` | idêntico |
| Arquivos modificados | 30 | 30 |
| Arquivos não rastreados | 14 | 15 (14 + este relatório) |
| Arquivos em staged | 0 | 0 |
| Stashes | 0 | 0 |
| Deletados/renomeados pendentes | 0 | 0 |
| Worktrees | 1 | 1 |
| Commits/push/merge/deploy | nenhum | nenhum |

Nenhuma divergência em relação ao estado de referência. A única mudança
produzida por esta rodada é a criação de `docs/RELATORIO-FECHAMENTO-GIT.md`.

## 2. Arquivos modificados (30)

| # | Arquivo | Linhas (+/−) |
|---|---|---|
| 1 | `backend/.env.example` | +14 / −0 |
| 2 | `backend/src/config/index.js` | +14 / −0 |
| 3 | `backend/src/integrations/payments/asaas/provider.js` | +15 / −0 |
| 4 | `backend/src/integrations/payments/simulator/provider.js` | +23 / −1 |
| 5 | `backend/src/modules/audit/routes.js` | +2 / −2 |
| 6 | `backend/src/modules/authentication/routes.js` | +13 / −8 |
| 7 | `backend/src/modules/authentication/service.js` | +218 / −70 |
| 8 | `backend/src/modules/customers/routes.js` | +3 / −9 |
| 9 | `backend/src/modules/customers/service.js` | +6 / −1 |
| 10 | `backend/src/modules/payments/events.js` | +3 / −0 |
| 11 | `backend/src/modules/payments/routes.js` | +7 / −5 |
| 12 | `backend/src/modules/payments/service.js` | +6 / −1 |
| 13 | `backend/src/modules/subscriptions/routes.js` | +4 / −3 |
| 14 | `backend/src/modules/webhooks/routes.js` | +3 / −6 |
| 15 | `backend/src/modules/webhooks/service.js` | +8 / −1 |
| 16 | `backend/src/shared/db.js` | +2 / −1 |
| 17 | `backend/src/shared/mailer.js` | +31 / −2 |
| 18 | `backend/src/shared/ratelimit.js` | +49 / −0 |
| 19 | `backend/src/shared/validate.js` | +37 / −1 |
| 20 | `backend/tests/helpers/fixtures.js` | +4 / −3 |
| 21 | `backend/tests/integration/auth.test.js` | +45 / −0 |
| 22 | `backend/tests/integration/payments-webhooks.test.js` | +80 / −0 |
| 23 | `backend/tests/integration/plans-customers.test.js` | +95 / −0 |
| 24 | `backend/tests/unit/payment-provider-guard.test.js` | +2 / −2 |
| 25 | `backend/tests/unit/validate.test.js` | +32 / −1 |
| 26 | `docs/AMBIENTE-DE-TESTES.md` | +66 / −16 |
| 27 | `frontend/assets/css/styles.css` | +7 / −65 |
| 28 | `frontend/assets/js/api.js` | +69 / −12 |
| 29 | `frontend/redefinir-senha.html` | +10 / −10 |
| 30 | `frontend/verificar-email.html` | +7 / −7 |

Total: 875 inserções, 227 remoções. Nenhum arquivo deletado ou renomeado.

## 3. Arquivos não rastreados (14)

| # | Arquivo | Bytes |
|---|---|---|
| 1 | `backend/src/modules/payments/valores.js` | 1.545 |
| 2 | `backend/src/shared/documento.js` | 1.746 |
| 3 | `backend/src/shared/money.js` | 2.250 |
| 4 | `backend/src/shared/tls-db.js` | 3.071 |
| 5 | `backend/tests/integration/p1a-tokens.test.js` | 13.927 |
| 6 | `backend/tests/unit/db-ssl-config.test.js` | 9.712 |
| 7 | `backend/tests/unit/documento.test.js` | 3.446 |
| 8 | `backend/tests/unit/frontend-para-centavos.test.js` | 3.616 |
| 9 | `backend/tests/unit/login-delay.test.js` | 2.806 |
| 10 | `backend/tests/unit/mailer-ambiente.test.js` | 5.457 |
| 11 | `backend/tests/unit/money.test.js` | 4.458 |
| 12 | `backend/tests/unit/webhook-payload.test.js` | 4.279 |
| 13 | `docs/RELATORIO-P0-FINAL.md` | 17.928 |
| 14 | `docs/RELATORIO-P0-PONTOS-1-6.md` | 16.899 |

Nenhum arquivo vazio. Os 12 arquivos `.js` passaram em `node --check`
(12/12, 0 falhas).

## 4. Classificação individual

Critérios usados: **necessário** = participa do build/execução; **teste** =
suíte automatizada; **documentação** = relatório/guia; **configuração** =
template ou ajuste de configuração; **temporário** = artefato descartável;
**sensível** = contém ou deriva credenciais; **não deve entrar** = artefato
local/gerado.

### 4.1 Modificados

| Arquivo | Classe | Justificativa |
|---|---|---|
| `backend/.env.example` | Configuração | Template versionável; apenas documenta TLS e teto de login, com placeholders |
| `backend/src/config/index.js` | Necessário (código) | Passa a exigir TLS verificado em produção via `tls-db.js` |
| `backend/src/integrations/payments/asaas/provider.js` | Necessário (código) | Allowlist/validação de payload do provedor |
| `backend/src/integrations/payments/simulator/provider.js` | Necessário (código) | Simulador endurecido (P0) |
| `backend/src/modules/audit/routes.js` | Necessário (código) | Controle de acesso da auditoria |
| `backend/src/modules/authentication/routes.js` | Necessário (código) | Fluxo de autenticação endurecido |
| `backend/src/modules/authentication/service.js` | Necessário (código) | Núcleo do P1-A (tokens, sessão, MFA) — hash preservado |
| `backend/src/modules/customers/routes.js` | Necessário (código) | Validação/limites de clientes |
| `backend/src/modules/customers/service.js` | Necessário (código) | Passa a importar `documento.js` |
| `backend/src/modules/payments/events.js` | Necessário (código) | Passa a importar `valores.js` |
| `backend/src/modules/payments/routes.js` | Necessário (código) | Checkout/token e validações |
| `backend/src/modules/payments/service.js` | Necessário (código) | Valores e tokens de checkout |
| `backend/src/modules/subscriptions/routes.js` | Necessário (código) | Validação de entrada |
| `backend/src/modules/webhooks/routes.js` | Necessário (código) | Allowlist de webhooks |
| `backend/src/modules/webhooks/service.js` | Necessário (código) | Processamento de eventos |
| `backend/src/shared/db.js` | Necessário (código) | Usa configuração TLS |
| `backend/src/shared/mailer.js` | Necessário (código) | P1-A — hash preservado |
| `backend/src/shared/ratelimit.js` | Necessário (código) | Teto global de login |
| `backend/src/shared/validate.js` | Necessário (código) | Validações e mensagens |
| `backend/tests/helpers/fixtures.js` | Teste | Fixtures alinhadas ao P0 |
| `backend/tests/integration/auth.test.js` | Teste | Cobertura de autenticação |
| `backend/tests/integration/payments-webhooks.test.js` | Teste | Cobertura de pagamentos/webhooks |
| `backend/tests/integration/plans-customers.test.js` | Teste | Cobertura de planos/clientes |
| `backend/tests/unit/payment-provider-guard.test.js` | Teste | Guardas do provedor |
| `backend/tests/unit/validate.test.js` | Teste | Validações |
| `docs/AMBIENTE-DE-TESTES.md` | Documentação | Guia do ambiente, SCRAM/roles e TLS |
| `frontend/assets/css/styles.css` | Necessário (frontend P1-A) | Hash preservado |
| `frontend/assets/js/api.js` | Necessário (frontend) | Cliente HTTP e conversão de centavos |
| `frontend/redefinir-senha.html` | Necessário (frontend P1-A) | Hash preservado |
| `frontend/verificar-email.html` | Necessário (frontend P1-A) | Hash preservado |

### 4.2 Não rastreados

| Arquivo | Classe | Justificativa |
|---|---|---|
| `backend/src/modules/payments/valores.js` | Necessário (código) | Valida valor do evento contra o pagamento |
| `backend/src/shared/documento.js` | Necessário (código) | Normalização/máscara de CPF/CNPJ |
| `backend/src/shared/money.js` | Necessário (código) | Conversão estrita decimal → centavos |
| `backend/src/shared/tls-db.js` | Necessário (código) | Exige `verify-full` em produção |
| `backend/tests/integration/p1a-tokens.test.js` | Teste | P1-A — hash preservado |
| `backend/tests/unit/db-ssl-config.test.js` | Teste | TLS ponta a ponta (3 testes condicionais) |
| `backend/tests/unit/documento.test.js` | Teste | CPF/CNPJ |
| `backend/tests/unit/frontend-para-centavos.test.js` | Teste | Conversão no frontend |
| `backend/tests/unit/login-delay.test.js` | Teste | Atraso progressivo de login |
| `backend/tests/unit/mailer-ambiente.test.js` | Teste | P1-A — hash preservado |
| `backend/tests/unit/money.test.js` | Teste | Dinheiro e `valores.js` |
| `backend/tests/unit/webhook-payload.test.js` | Teste | Payload de webhook |
| `docs/RELATORIO-P0-FINAL.md` | Documentação | Relatório final do P0 (11 seções) |
| `docs/RELATORIO-P0-PONTOS-1-6.md` | Documentação | Relatório consolidado dos pontos 1–6 |

Nenhum arquivo pendente foi classificado como temporário, sensível ou
impróprio para o Git.

### 4.3 Dependências entre os arquivos

Todos os imports novos apontam para arquivos presentes na relação da seção 9:

- `backend/src/config/index.js` → `backend/src/shared/tls-db.js`
- `backend/src/modules/payments/events.js` → `backend/src/modules/payments/valores.js`
- `backend/src/modules/payments/valores.js` → `backend/src/shared/money.js`
- `backend/src/modules/customers/service.js` → `backend/src/shared/documento.js`
- `backend/tests/unit/db-ssl-config.test.js` → `backend/src/shared/tls-db.js`
- `backend/tests/unit/money.test.js` → `money.js` e `valores.js`
- `backend/tests/unit/documento.test.js` → `documento.js`
- `backend/tests/unit/frontend-para-centavos.test.js` → `frontend/assets/js/api.js`

Os testes novos entram nos globs já existentes de `package.json`
(`tests/unit/*.test.js` e `tests/integration/*.test.js`); não é necessário
alterar o `package.json`. Não há import pendente apontando para arquivo fora
da relação.

## 5. Verificação de segredos

**Método 1 — valores reais.** Foram extraídos, sem exibição, os valores de:
senha de `ciclo_app` (`backend/.env`), `SESSION_SECRET` e `WEBHOOK_SECRET`
de `.env` e `.env.test`, e a senha administrativa de `.env.admin`. Cada um foi
procurado no conteúdo integral de **116 arquivos** (102 rastreados + 14 não
rastreados), excluindo apenas os três `.env` de origem.

**Resultado: 0 ocorrências de valores reais.**

**Método 2 — padrões.** Varredura dos mesmos 116 arquivos:

| Padrão | Ocorrências | Situação |
|---|---|---|
| Chave privada (`BEGIN ... PRIVATE KEY`) | 0 | — |
| Certificado embutido (`BEGIN CERTIFICATE`) | 0 | — |
| Chave Asaas (`sk_live_`/`pk_test_`…) | 0 | — |
| Segredo de webhook (`whsec_…`) | 0 | — |
| Token GitHub (`ghp_…`, `github_pat_…`) | 0 | — |
| Chave AWS (`AKIA…`) | 0 | — |
| URL PostgreSQL com credencial | 36 | Placeholders (`senha-ficticia`, `senha`) e URLs de teste |
| “Senha literal” | 20 | Senhas fictícias de teste e código de validação |
| E-mail | 117 | Dados sintéticos (`@ciclo.local`, `@example.com`, domínios de teste) |
| CPF formatado | 22 | Documentos fictícios (`000.000.000-00`, `111.111.111-11`) |
| Sequência de 13–19 dígitos | 32 | Números de cartão fictícios de teste |
| Caminho local Windows | 12 | Documentação (ver observação abaixo) |
| Caminho `C:\tmp` | 6 | Relatórios (backups) |

Nenhum dos achados de padrão é credencial real. Os arquivos versionáveis
sensíveis (`backend/.env.example`, `backend/.env.test.example`) contêm somente
placeholders.

**Caminhos locais:** seis documentos citam caminhos absolutos do ambiente
(`C:\Users\<usuario>\...`) ou de backup (`C:\tmp\...`). Não são segredos, mas
revelam o ambiente local; ver seção 11. `docs/AMBIENTE-DE-TESTES.md` usa o
placeholder `C:\Users\<usuario>`.

## 6. Verificação do `.gitignore`

`.gitignore` vigente:

```text
node_modules/
.env
.env.*
!.env.example
!.env.test.example
.local-outbox/
coverage/
*.log
.DS_Store
Thumbs.db
.pgdata/
.tmp/
```

Conferência com `git check-ignore -v` (não apenas leitura do arquivo):

| Caminho | Situação | Regra |
|---|---|---|
| `backend/.env` | ignorado | `.gitignore:2` |
| `backend/.env.test` | ignorado | `.gitignore:3` |
| `backend/.env.admin` | ignorado | `.gitignore:3` |
| `.pgdata/` e conteúdo | ignorado | `.gitignore:11` |
| `.tmp/` | ignorado | `.gitignore:12` |
| `backend/.local-outbox/` | ignorado | `.gitignore:6` |
| `backend/node_modules/` | ignorado | `.gitignore:1` |
| `backend/.env.example` | **não** ignorado (correto) | `!.env.example` |
| `backend/.env.test.example` | **não** ignorado (correto) | `!.env.test.example` |

- `.git/info/exclude` não tem regras ativas (somente comentários).
- Entre os 102 arquivos rastreados, nenhum tem extensão `.crt`, `.key`,
  `.pem`, `.p12`, `.pfx`, `.sqlite`, `.db`, `.zip`, `.bak`, `.orig`, `.tmp`,
  `.exe` ou `.dll`.
- Os únicos rastreados que casam com “env” são os dois templates
  (`.env.example` e `.env.test.example`), ambos com placeholders.
- Nenhum log ou backup está rastreado.

## 7. Hashes dos sete arquivos P1-A

Todos idênticos ao backup `CICLO-backup-p0final-20261213-201847` e ao snapshot
`CICLO-snapshot-rodada-final-20261212-235221`:

```text
24B7834CDEAB0BE1CC409AD41D3CC3A54DFF7720DFC099D3390DAD27DF244B30  frontend/assets/css/styles.css
527A76E4E87679BE6CFE704430ADF7F6D2A8DD9C41016EC8303AB4F01F5D2491  frontend/redefinir-senha.html
6E8AB65781B90FCE0FFDC5560E5221FBD1ED89E4258F8E4FB06EC91B58ED6AA7  frontend/verificar-email.html
27FCB78416287633481FF14E69C553DAEE85405C231554354909CA8ACCC0C7AD  backend/src/shared/mailer.js
FCE345A9DCBFB1B0717ACE9D8A499ABC7208EACC48BC6C1E81E393333F4FBD46  backend/src/modules/authentication/service.js
7FB34CF0DE2A9F1302593B5329FC381E4A151C9470006547F23CC582B52DFC4E  backend/tests/integration/p1a-tokens.test.js
7BE7E85406D9AA1937EA86BAC59937866E73E07C76FCA3CB7A34E9388CC95767  backend/tests/unit/mailer-ambiente.test.js
```

## 8. Backups verificados

Backups em `C:\tmp` (fora do repositório, não entram no Git):

| Diretório | Manifesto | SHA-256 do manifesto | Integridade |
|---|---|---|---|
| `CICLO-backup-p0final-20261213-201847` | 378 linhas | `CB59D9C36548747235BE004BA2DB13DDF7FAE3D64D476AB8F82ADE31B1FB37D5` | **378/378 OK** (0 ausentes, 0 divergentes) |
| `CICLO-snapshot-rodada-final-20261212-235221` | 379 linhas | `983C76BF04E1DFC14C360BC2750888D2C11926FC3580AC8C8B7F9F7249632F6A` | **379/379 OK** |
| `CICLO-backup-p1a-20261212-211102` | 355 linhas | `2B75462A384D206BF1F00E43987665CCD0E40CD00FBB76D0751B826972C23EEA` | **355/355 OK** |
| `CICLO-backup-final-20261212-230443` | 406 linhas | `011DFE6CEAEBD47F863D559FB4ACE62000A9D358992DC733CCC75A65B3BE9EE9` | **406/406 OK** |
| `CICLO-snapshot-rodada3-20261212-232858` | 374 linhas | `226677AB1F6F2714EA7A09912E63C7CFE039252EE1475FFAEE5968B2BD85D5EF` | manifesto presente |
| `CICLO-snapshot-p456-20261212-234858` | 379 linhas | `0482364399972E9BA62FB0B18B50E1D3E076642DA3FB95C869C1B57BA2EB5335` | manifesto presente |
| `CICLO-snapshot-p456-final-20261212-234928` | 379 linhas | `C25762D1D51F2CDF2E43C2EAFF36036C4DE1F386742D83C057F16DE10ABF3769` | manifesto presente |
| `CICLO-backup-20261210-172325` | sem manifesto | — | rodada antiga |
| `CICLO-backup-completo-20261210` | sem manifesto | — | rodada antiga |
| `CICLO-backup-pre-github-correcao-20261211` | sem manifesto | — | rodada antiga |
| `CICLO-backup-p0-20261212-191447` | sem manifesto | — | rodada antiga |

Os quatro backups/snapshots com manifesto foram recomputados por inteiro:
0 arquivos ausentes e 0 divergentes. O backup mais recente
(`CICLO-backup-p0final-20261213-201847`) contém cópia do projeto e os originais
de configuração em `pgdata-config/`.

## 9. Relação exata dos arquivos aptos ao próximo commit

Todos os 44 arquivos auditados são trabalho legítimo do projeto e podem entrar
no commit. Somando este relatório, a relação final tem **45 arquivos**.

### 9.1 Código de aplicação (22)

```text
backend/src/config/index.js
backend/src/integrations/payments/asaas/provider.js
backend/src/integrations/payments/simulator/provider.js
backend/src/modules/audit/routes.js
backend/src/modules/authentication/routes.js
backend/src/modules/authentication/service.js
backend/src/modules/customers/routes.js
backend/src/modules/customers/service.js
backend/src/modules/payments/events.js
backend/src/modules/payments/routes.js
backend/src/modules/payments/service.js
backend/src/modules/payments/valores.js
backend/src/modules/subscriptions/routes.js
backend/src/modules/webhooks/routes.js
backend/src/modules/webhooks/service.js
backend/src/shared/db.js
backend/src/shared/documento.js
backend/src/shared/mailer.js
backend/src/shared/money.js
backend/src/shared/ratelimit.js
backend/src/shared/tls-db.js
backend/src/shared/validate.js
```

### 9.2 Frontend (4)

```text
frontend/assets/css/styles.css
frontend/assets/js/api.js
frontend/redefinir-senha.html
frontend/verificar-email.html
```

### 9.3 Testes (14)

```text
backend/tests/helpers/fixtures.js
backend/tests/integration/auth.test.js
backend/tests/integration/p1a-tokens.test.js
backend/tests/integration/payments-webhooks.test.js
backend/tests/integration/plans-customers.test.js
backend/tests/unit/db-ssl-config.test.js
backend/tests/unit/documento.test.js
backend/tests/unit/frontend-para-centavos.test.js
backend/tests/unit/login-delay.test.js
backend/tests/unit/mailer-ambiente.test.js
backend/tests/unit/money.test.js
backend/tests/unit/payment-provider-guard.test.js
backend/tests/unit/validate.test.js
backend/tests/unit/webhook-payload.test.js
```

### 9.4 Configuração (1)

```text
backend/.env.example
```

### 9.5 Documentação (4)

```text
docs/AMBIENTE-DE-TESTES.md
docs/RELATORIO-FECHAMENTO-GIT.md   (este relatório)
docs/RELATORIO-P0-FINAL.md
docs/RELATORIO-P0-PONTOS-1-6.md
```

### 9.6 Comando de staging sugerido (NÃO executado)

Staging explícito, sem `git add .` e sem diretórios que possam varrer arquivos
ignorados:

```powershell
git add -- `
  backend/.env.example `
  backend/src/config/index.js `
  backend/src/integrations/payments/asaas/provider.js `
  backend/src/integrations/payments/simulator/provider.js `
  backend/src/modules/audit/routes.js `
  backend/src/modules/authentication/routes.js `
  backend/src/modules/authentication/service.js `
  backend/src/modules/customers/routes.js `
  backend/src/modules/customers/service.js `
  backend/src/modules/payments/events.js `
  backend/src/modules/payments/routes.js `
  backend/src/modules/payments/service.js `
  backend/src/modules/payments/valores.js `
  backend/src/modules/subscriptions/routes.js `
  backend/src/modules/webhooks/routes.js `
  backend/src/modules/webhooks/service.js `
  backend/src/shared/db.js `
  backend/src/shared/documento.js `
  backend/src/shared/mailer.js `
  backend/src/shared/money.js `
  backend/src/shared/ratelimit.js `
  backend/src/shared/tls-db.js `
  backend/src/shared/validate.js `
  backend/tests/helpers/fixtures.js `
  backend/tests/integration/auth.test.js `
  backend/tests/integration/p1a-tokens.test.js `
  backend/tests/integration/payments-webhooks.test.js `
  backend/tests/integration/plans-customers.test.js `
  backend/tests/unit/db-ssl-config.test.js `
  backend/tests/unit/documento.test.js `
  backend/tests/unit/frontend-para-centavos.test.js `
  backend/tests/unit/login-delay.test.js `
  backend/tests/unit/mailer-ambiente.test.js `
  backend/tests/unit/money.test.js `
  backend/tests/unit/payment-provider-guard.test.js `
  backend/tests/unit/validate.test.js `
  backend/tests/unit/webhook-payload.test.js `
  docs/AMBIENTE-DE-TESTES.md `
  docs/RELATORIO-FECHAMENTO-GIT.md `
  docs/RELATORIO-P0-FINAL.md `
  docs/RELATORIO-P0-PONTOS-1-6.md `
  frontend/assets/css/styles.css `
  frontend/assets/js/api.js `
  frontend/redefinir-senha.html `
  frontend/verificar-email.html
```

Após o staging, recomenda-se `git status` e `git diff --cached --stat` antes
de qualquer commit. Nada disso foi executado nesta rodada.

## 10. Arquivos que devem permanecer locais

| Caminho | Motivo |
|---|---|
| `backend/.env` | Contém a senha real de `ciclo_app` e segredos de sessão/webhook |
| `backend/.env.test` | Contém a senha real de `ciclo_app` e segredos de teste |
| `backend/.env.admin` | Contém a senha do superusuário administrativo `ciclo_admin` |
| `.pgdata/` (74,8 MB) | Dados e configuração do cluster local (`pg_hba.conf`, logs, catálogos) |
| `.tmp/` | Scripts e logs temporários de rodadas anteriores |
| `backend/.local-outbox/` | Mensagens de e-mail simuladas (`MAIL_MODE=file`) |
| `backend/node_modules/` (4,2 MB) | Dependências instaladas, reproduzíveis por `npm install` |
| `*.log` (inclusive em `.pgdata/` e `.tmp/`) | Logs de execução |
| `C:\tmp\CICLO-*` | Backups e snapshots fora do repositório |

Nenhum desses caminhos está rastreado ou aparece em `git status`; todos são
cobertos pelo `.gitignore` ou ficam fora do repositório.

## 11. Problemas encontrados

**Nenhum bloqueio.** A preparação está concluída. Observações não bloqueantes:

1. **Fim de linha:** `core.autocrlf=true` (configuração global) e ausência de
   `.gitattributes` geram avisos de LF → CRLF em todos os arquivos de texto.
   O conteúdo versionado não muda; se o time quiser consistência entre
   sistemas, vale adicionar um `.gitattributes` em uma rodada futura. Não foi
   feito aqui porque esta rodada não altera código/configuração.
2. **Caminhos locais na documentação:** seis documentos citam caminhos
   absolutos (`C:\Users\<usuario>\...` e `C:\tmp\...`). Não são segredos, mas
   expõem o ambiente local se o repositório for público. Os relatórios são
   consistentes com os documentos já rastreados; a limpeza, se desejada, deve
   ser feita em rodada própria.
3. **Testes TLS:** sem `ssl = on` e sem `.pgdata/server.crt`, os três testes
   TLS ficam SKIP (comportamento documentado). Isso não impede o commit.
4. **Backups antigos sem manifesto:** quatro diretórios de 10–12/12 não têm
   `MANIFESTO-SHA256.txt`. Os quatro backups/snapshots recentes com manifesto
   foram verificados por inteiro e cobrem a preservação do trabalho atual.
5. **Rastreamento remoto:** a branch `p0-ciclo` rastreia `origin/p0-ciclo`, que
   está no mesmo HEAD. Nenhum push deve ser feito sem autorização explícita.
6. **Identidade de commit:** `user.name` e `user.email` estão configurados
   (`Leandrodev7` / e-mail noreply do GitHub), portanto o commit não será
   bloqueado por identidade ausente.
7. **Nenhum hook ativo** em `.git/hooks` e `core.hooksPath` vazio.

## 12. Custo e confirmação

- **Custo:** R$ 0,00. Nenhum serviço, API, dependência ou recurso pago foi
  utilizado.
- Nenhum comando de staging, commit, push, merge ou deploy foi executado.
- `git reset`, `checkout` destrutivo e `clean` não foram usados.
- Nenhum arquivo de trabalho, código, teste ou configuração foi alterado ou
  apagado.
- `main` e `origin/main` permanecem em
  `39f0df255c13d7dbf242fd776b9c407dde180d23`.
- A única alteração desta rodada é a criação deste relatório.
- Estado final: `p0-ciclo` em `637ffbf7f18b88038441b76b13b1eb451e957814`,
  30 modificados, 15 não rastreados (14 + este relatório), 0 em staged,
  0 stashes.

## Anexo A — hashes SHA-256 dos 44 arquivos auditados

```text
0E2482DEBCCA8BF25C7E7476FDC9652EA6615A5CB52F6E85E28BE2D46FF647B3  backend/.env.example
215F616893B3D19B7852D746E1EB650B7E417A3F45583188F67BC118921B3888  backend/src/config/index.js
1B0B5419B12234797FBE0EAD78F1C666390E015AFCC824F4A07489D79EB05445  backend/src/integrations/payments/asaas/provider.js
FE8A74CCDF82630DD5580EEEAC36EA7B1FB4E958E0C2FB45D669E7999E5F9B9A  backend/src/integrations/payments/simulator/provider.js
324FAA69AB898297420997E1185C51AA7DF1474DAD413DE7D77568BD5E20A03E  backend/src/modules/audit/routes.js
BAC12E2E804780389C3E853FD2280AAA281FC909261A4954640A5956B64CFE34  backend/src/modules/authentication/routes.js
FCE345A9DCBFB1B0717ACE9D8A499ABC7208EACC48BC6C1E81E393333F4FBD46  backend/src/modules/authentication/service.js
AAC734EE7708EECA10DE7B1CE7B87A1D6580CB3A99DDFDA7B2870D91CDABE299  backend/src/modules/customers/routes.js
5397AB083FEDC20C22D825AE8E6354080263EB541A7009F68D0A915C40CD76C1  backend/src/modules/customers/service.js
04354A0CFB9531DAAF49CE50637EA60C7AC9A25B8B7FD60B6E60B9B18B08C9C5  backend/src/modules/payments/events.js
C480611607DA780F328FE210370367A6A2DC94BC897A9FFE3A1117CAA97E3D41  backend/src/modules/payments/routes.js
76DA5BDADDE8EB13B5EB6318B977B99DDE1E99C5E59A03D726DF38B655117328  backend/src/modules/payments/service.js
0A24A0F70563B920F746FE53F5F792FC7BDAAB865DD2C6EDD444A826A5DDC8F5  backend/src/modules/payments/valores.js
AA57D3C0052DEFA0B41B8F4A91D85E76CF6C2C35411AA123E3AD09DC4311C181  backend/src/modules/subscriptions/routes.js
AAB236EA92883E5506F06022AB34E77728A4023C7ED91E4F322ECE3B3314483C  backend/src/modules/webhooks/routes.js
36EED30F4FD4E751B2491850EAE74CC50177E7D4A16190216629697B47642884  backend/src/modules/webhooks/service.js
7607A8A68CCDC94476AE03A8527BEC1E7BCB7AFC4ADE60E079C47AD8FCDF81D1  backend/src/shared/db.js
27A543139CCA1D4937001CCAB3F808815E794FC8C2C3A1F58E6702B69B47D821  backend/src/shared/documento.js
27FCB78416287633481FF14E69C553DAEE85405C231554354909CA8ACCC0C7AD  backend/src/shared/mailer.js
10FE2BD1C1569926FD5921B08B0012107E6838A54E4A61DB651D19C4B06D875D  backend/src/shared/money.js
6AC648AF5728A5E47591CA17E383680270E1E9C25DA041DBDA5240ACD2941725  backend/src/shared/ratelimit.js
366B42455C1F298CBA0D5DE7412580AE66DC19B936DFA36D5AFE3638C4DB162A  backend/src/shared/tls-db.js
251F51488E5AEDF14E2697B6D07EC2D07421E9A9BA1EE2DC91107F23DAAD0FEE  backend/src/shared/validate.js
CE1C00D0032E1EBC9950D5D2EB150172619C3E21E05F34B35EE176E9B45F3EE3  backend/tests/helpers/fixtures.js
CBB8387435A2D7177B26432DA4CEC9239D99F5086C05CFFAD0B53FA72E66C9EA  backend/tests/integration/auth.test.js
7FB34CF0DE2A9F1302593B5329FC381E4A151C9470006547F23CC582B52DFC4E  backend/tests/integration/p1a-tokens.test.js
C4E0492324E8912495239B735D22141D724029AEBB4DD03A05099DE3D0B12A5B  backend/tests/integration/payments-webhooks.test.js
EF4FD8CE92AF00FB4316EF7832D2331D06AEFEC9CA24FE47D32DDF41525AB7C6  backend/tests/integration/plans-customers.test.js
51675805E8339EFF5F5190283B5A42D3B4851EFDD9D6DA3B61E837106C0EA857  backend/tests/unit/db-ssl-config.test.js
6F3CA3F7513C3422AEE553C8B888D5358104678C7FB0D98586EC2D54B0BF6388  backend/tests/unit/documento.test.js
C4C699D79DA5DD0DDD49E0C8256AABF2F39C7CD35751F185B39223A9B8CE7001  backend/tests/unit/frontend-para-centavos.test.js
0A8C666FE750ED37FDC0EE9BEF376E22B11C54B6FC5DF332EE221C5FDA29A22D  backend/tests/unit/login-delay.test.js
7BE7E85406D9AA1937EA86BAC59937866E73E07C76FCA3CB7A34E9388CC95767  backend/tests/unit/mailer-ambiente.test.js
E527CC9253A20A5AE567776847B729390BB083137AB3B318C3BE6C2B18FB1385  backend/tests/unit/money.test.js
2F1985CA74591EF80A425250ED4F5B6E158465349D216B4A31F851C98C4C50FA  backend/tests/unit/payment-provider-guard.test.js
5154878FA2D2D92CA1D9BA6DD07E0ABFF802AB3B61D7E1924A8D28C4C0C14F36  backend/tests/unit/validate.test.js
9A91DC31DD5584FE9AF07D5D53A0C67BF0BB19CE2FBBACCA38A1DD5B6B52DCB3  backend/tests/unit/webhook-payload.test.js
243AEC40AC1D61558EE742D2AC5B13FB22789BA397976895CAE26DE21803E98F  docs/AMBIENTE-DE-TESTES.md
9A967599A1D8758ED9C91BE87935A105512CA4D50D41ED71A1817976ADA51FB7  docs/RELATORIO-P0-FINAL.md
FF6CAAF80ABFF1A4FD7E30DDC2541D453C9EEC5BD721A30E4BB37BF18D2F2B18  docs/RELATORIO-P0-PONTOS-1-6.md
24B7834CDEAB0BE1CC409AD41D3CC3A54DFF7720DFC099D3390DAD27DF244B30  frontend/assets/css/styles.css
A393A76E1A916F3F52BA7C299A594A108DAB292302A4845A595029BA54875BF0  frontend/assets/js/api.js
527A76E4E87679BE6CFE704430ADF7F6D2A8DD9C41016EC8303AB4F01F5D2491  frontend/redefinir-senha.html
6E8AB65781B90FCE0FFDC5560E5221FBD1ED89E4258F8E4FB06EC91B58ED6AA7  frontend/verificar-email.html
```

Este relatório foi criado depois da coleta e, por isso, não aparece no
manifesto acima.
