# Relatório do commit local — CICLO

- **Data:** 13/12/2026
- **Branch:** `p0-ciclo`
- **Commit criado:** `e6316593b1cc64d482419a7e9d908803f3601ce8`
- **Commit pai:** `637ffbf7f18b88038441b76b13b1eb451e957814`
- **Árvore do commit:** `b56c14baeaac8b9173f0bf8b3f90afdf8d53b07b`
- **Mensagem:** `chore: consolidar correções e validações P0`
- **`main` e `origin/main`:** `39f0df255c13d7dbf242fd776b9c407dde180d23` (intactas)
- **Custo:** R$ 0,00
- **Publicação:** nenhum push, merge ou deploy

> **Este relatório não faz parte do commit `e631659`.** Ele foi criado depois e
> permanece local (não rastreado), conforme a instrução de não gerar um segundo
> commit apenas para incluí-lo.

## 1. Estado inicial e final

| Item | Início | Fim |
|---|---|---|
| Diretório | `C:\Users\<usuario>\Documents\CICLO` | idêntico |
| Branch | `p0-ciclo` | `p0-ciclo` |
| HEAD | `637ffbf7f18b88038441b76b13b1eb451e957814` | `e6316593b1cc64d482419a7e9d908803f3601ce8` |
| `main` | `39f0df255c13d7dbf242fd776b9c407dde180d23` | idêntico |
| `origin/main` | `39f0df255c13d7dbf242fd776b9c407dde180d23` | idêntico |
| `origin/p0-ciclo` | `637ffbf7f18b88038441b76b13b1eb451e957814` | idêntico (sem push) |
| Modificados | 30 | 3 (documentos revisados fora do commit) |
| Não rastreados | 15 | 1 (este relatório) |
| Em staged | 0 | 0 |
| Stashes | 0 | 0 |
| Deletados/renomeados | 0 | 0 |
| Commits no repositório | 5 | 6 |

O 15º não rastreado do início era `docs/RELATORIO-FECHAMENTO-GIT.md`, criado na
rodada de auditoria anterior — por isso 15 e não 14.

## 2. Conferência inicial

- Diretório e repositório corretos; branch `p0-ciclo`.
- HEAD exato `637ffbf7f18b88038441b76b13b1eb451e957814`.
- `main` e `origin/main` em `39f0df255c13d7dbf242fd776b9c407dde180d23`.
- 0 arquivos staged, 0 stash, 1 worktree, 0 deletados/renomeados.
- Backups existentes e íntegros:
  - `C:\tmp\CICLO-backup-p0final-20261213-201847` — manifesto 378 linhas.
  - `C:\tmp\CICLO-snapshot-rodada-final-20261212-235221` — manifesto 379 linhas.

## 3. Backup dos seis documentos

Antes de qualquer edição:

- Destino: `C:\tmp\CICLO-backup-docs-20261213-205328` (fora do repositório).
- Estrutura preservada em `docs/`, com `MANIFESTO-SHA256.txt`.
- Verificação: **6/6 hashes conferem, 0 divergentes**.
- SHA-256 do manifesto: `96CAF5292DBFD738018195C5931E5D9FB349A67815D158D73A57592A4AEF3867`.

## 4. Revisão dos seis documentos

Critério: substituir apenas referências locais desnecessárias; preservar
evidências, resultados, hashes, conclusões e procedimentos. O nome da conta
local foi anonimizado para `<usuario>` (mesma convenção já usada em
`docs/AMBIENTE-DE-TESTES.md`).

| Documento | Alteração | Hash antes | Hash depois |
|---|---|---|---|
| `docs/AMBIENTE-DE-TESTES.md` | **Nenhuma.** Já usava `C:\Users\<usuario>`; o caminho é genérico e necessário ao comando PowerShell de recriação do cluster | `243AEC40…E98F` | `243AEC40…E98F` |
| `docs/RELATORIO-AUDITORIA-TECNICA-FINAL.md` | Cabeçalho Projeto/Backend → “raiz do repositório CICLO” / `backend/`; `data_directory` e menções a caminhos com espaços → `<usuario>` | `BB4F439E…E098` | `CACEE476…13FA` |
| `docs/RELATORIO-CORRECOES-AUDITORIA-TECNICA.md` | Mesmo tratamento no cabeçalho, no `dataDir` e na linha de status real do cluster | `7607C1A4…80D` | `046052C0…B088` |
| `docs/RELATORIO-P0-FINAL.md` | Cabeçalho e tabela de estado → “raiz do repositório CICLO” | `9A967599…1FB7` | `C28D2FD7…B6F1` |
| `docs/RELATORIO-P0-PONTOS-1-6.md` | Cabeçalho → “raiz do repositório CICLO”; remoção de um espaço à direita na linha 63 (linha de contexto vazia em bloco que reproduz um diff) | `FF6CAAF8…2B18` | `069BA7CE…7420` |
| `docs/RELATORIO-VERIFICACAO-FINAL.md` | Caminho do próprio relatório → `docs/RELATORIO-VERIFICACAO-FINAL.md` | `51B6C579…CB49` | `36E16F21…54C5` |

Mantidos intencionalmente:

- **Caminhos de backup em `C:\tmp`** em `RELATORIO-P0-FINAL.md` (2),
  `RELATORIO-P0-PONTOS-1-6.md` (3) e `RELATORIO-VERIFICACAO-FINAL.md` (1):
  identificam os diretórios de evidência e os manifestos citados.
- **Hashes, contagens, PIDs, resultados de teste e conclusões:** inalterados.
- **`C:\Program Files\PostgreSQL\18\bin`** no guia: caminho de instalação, não é
  dado do usuário.

Observação de integridade: o Anexo A de `docs/RELATORIO-FECHAMENTO-GIT.md`
registra os hashes de auditoria de `RELATORIO-P0-FINAL.md` e
`RELATORIO-P0-PONTOS-1-6.md`. Como os dois foram revisados depois, esses dois
valores do anexo passam a descrever o estado **anterior** à revisão. O anexo não
foi alterado porque `RELATORIO-FECHAMENTO-GIT.md` está fora do escopo de edição
desta rodada; a divergência fica registrada aqui e os hashes novos constam na
tabela acima.

## 5. Divergência de prefixos e decisão

A lista de 45 caminhos recebida usava prefixos que não existem no repositório:

| Recebido | Real | Qtd. |
|---|---|---|
| `backend/config/…`, `backend/integrations/…`, `backend/modules/…`, `backend/shared/…` | `backend/src/…` | 22 |
| `assets/…`, `redefinir-senha.html`, `verificar-email.html` | `frontend/…` | 4 |
| `.env.example` | `backend/.env.example` | 1 |

Os outros 18 (14 testes + 4 documentos) já conferiam exatamente. Nenhuma
substituição foi inventada: a divergência foi reportada e a normalização foi
**autorizada expressamente** antes do staging. A regra de prefixo aplicada é
determinística e produziu 45 caminhos únicos, todos existentes e todos
pendentes, idênticos 1:1 à lista já validada na seção 9.6 de
`docs/RELATORIO-FECHAMENTO-GIT.md`.

## 6. Verificações de segurança e integridade

### 6.1 Antes do commit

- `git diff --cached --check`: **exit 0** (após corrigir o único espaço à
  direita, na linha 63 de `RELATORIO-P0-PONTOS-1-6.md`).
- Staged: **45 arquivos**, 45 únicos; **0 extras** e **0 faltando** em relação à
  lista autorizada.
- Nenhum `.env` real, `.pgdata`, backup, log, certificado, chave privada,
  `node_modules` ou arquivo temporário staged.
- O único arquivo com “env” no nome é `backend/.env.example` (template).
- Varredura dos **3.816 linhas adicionadas** do diff staged:
  - 0 chaves privadas (`BEGIN … PRIVATE KEY`);
  - 0 certificados (`BEGIN CERTIFICATE`);
  - 0 tokens Asaas (`sk_live_`/`pk_test_`), GitHub (`ghp_`/`github_pat_`) ou AWS
    (`AKIA…`);
  - 0 segredos de webhook (`whsec_`);
  - 0 ocorrências de `C:\Users\Lenovo`.
- Comparação com os **valores reais** de `.env`, `.env.test` e `.env.admin`
  (senha do banco, `SESSION_SECRET`, `WEBHOOK_SECRET`, senha administrativa):
  **0 ocorrências**.
- 0 arquivos binários; nenhuma mudança de modo (apenas `create mode 100644`).
- `backend/.env.example` contém apenas placeholders e comentários.

### 6.2 Arquivos protegidos P1-A (hash após o commit)

```text
24B7834CDEAB0BE1CC409AD41D3CC3A54DFF7720DFC099D3390DAD27DF244B30  frontend/assets/css/styles.css
527A76E4E87679BE6CFE704430ADF7F6D2A8DD9C41016EC8303AB4F01F5D2491  frontend/redefinir-senha.html
6E8AB65781B90FCE0FFDC5560E5221FBD1ED89E4258F8E4FB06EC91B58ED6AA7  frontend/verificar-email.html
27FCB78416287633481FF14E69C553DAEE85405C231554354909CA8ACCC0C7AD  backend/src/shared/mailer.js
FCE345A9DCBFB1B0717ACE9D8A499ABC7208EACC48BC6C1E81E393333F4FBD46  backend/src/modules/authentication/service.js
7FB34CF0DE2A9F1302593B5329FC381E4A151C9470006547F23CC582B52DFC4E  backend/tests/integration/p1a-tokens.test.js
7BE7E85406D9AA1937EA86BAC59937866E73E07C76FCA3CB7A34E9388CC95767  backend/tests/unit/mailer-ambiente.test.js
```

Todos idênticos ao backup `CICLO-backup-p0final-20261213-201847` e ao snapshot
`CICLO-snapshot-rodada-final-20261212-235221`.

### 6.3 Preservação local

- `backend/.env`, `backend/.env.test`, `backend/.env.admin` mantidos, com os
  mesmos tamanhos (356, 349 e 207 bytes).
- `.pgdata/` com **1.733 arquivos** preservados; `pg_hba.conf` presente;
  `server.crt`/`server.key` ausentes (TLS temporário já removido).
- `backend/node_modules/` com **842 arquivos** preservado.
- `.env`, `.env.test`, `.env.admin`, `.pgdata/`, `.tmp/`, `.local-outbox/` e
  `node_modules/` continuam ignorados (`git check-ignore`).
- Nenhum rastreado sensível além de `backend/.env.example` e
  `backend/.env.test.example` (ambos templates).

## 7. Arquivos incluídos no commit (45)

### 7.1 Backend (22)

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

### 7.2 Frontend (4)

```text
frontend/assets/css/styles.css
frontend/assets/js/api.js
frontend/redefinir-senha.html
frontend/verificar-email.html
```

### 7.3 Testes (14)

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

### 7.4 Configuração (1)

```text
backend/.env.example
```

### 7.5 Documentação (4)

```text
docs/AMBIENTE-DE-TESTES.md
docs/RELATORIO-FECHAMENTO-GIT.md
docs/RELATORIO-P0-FINAL.md
docs/RELATORIO-P0-PONTOS-1-6.md
```

Conferência: `git show --name-only HEAD` retornou **45 arquivos, 45 únicos,
0 extras, 0 faltando**. Total do commit: **3.816 inserções, 227 remoções**.

## 8. Commit

```text
commit e6316593b1cc64d482419a7e9d908803f3601ce8
tree   b56c14baeaac8b9173f0bf8b3f90afdf8d53b07b
parent 637ffbf7f18b88038441b76b13b1eb451e957814

    chore: consolidar correções e validações P0
```

- Autor/committer: `Leandrodev7 <114834518+Leandrodev7@users.noreply.github.com>`.
- `git diff --check HEAD^ HEAD`: exit 0.
- Um único commit nesta rodada.

## 9. Confirmações finais

- `main` local permaneceu em `39f0df255c13d7dbf242fd776b9c407dde180d23`.
- `origin/main` permaneceu em `39f0df255c13d7dbf242fd776b9c407dde180d23`.
- `origin/p0-ciclo` permaneceu em `637ffbf7f18b88038441b76b13b1eb451e957814`;
  a branch local está **1 commit à frente** — nenhum push foi feito.
- Nenhum merge, rebase, reset, clean ou troca de branch.
- Nenhum arquivo, backup, dado ou configuração apagado.
- Nenhuma dependência instalada; nenhum serviço pago; custo R$ 0,00.

## 10. Estado final do Git

```text
 M docs/RELATORIO-AUDITORIA-TECNICA-FINAL.md
 M docs/RELATORIO-CORRECOES-AUDITORIA-TECNICA.md
 M docs/RELATORIO-VERIFICACAO-FINAL.md
?? docs/RELATORIO-COMMIT-LOCAL.md
```

- 0 arquivos em staged; 0 stashes; 0 deletados.
- Os três documentos modificados foram revisados nesta rodada, mas **não
  estavam entre os 45 autorizados** — por isso permanecem fora do commit.
- Este relatório permanece não rastreado, conforme instruído.
- Nenhum arquivo de trabalho foi perdido.

## 11. Pendências abertas

1. **Três documentos revisados fora do commit** (`RELATORIO-AUDITORIA-TECNICA-FINAL.md`,
   `RELATORIO-CORRECOES-AUDITORIA-TECNICA.md`, `RELATORIO-VERIFICACAO-FINAL.md`)
   aguardam uma rodada/commit próprios, se desejado.
2. **Anexo A do relatório de fechamento:** os hashes de `RELATORIO-P0-FINAL.md` e
   `RELATORIO-P0-PONTOS-1-6.md` descrevem o estado anterior à revisão (ver seção 4).
3. **Push:** a branch `p0-ciclo` está 1 commit à frente de `origin/p0-ciclo`;
   publicar exige autorização explícita.
4. **Fim de linha:** `core.autocrlf=true` sem `.gitattributes` continua gerando
   avisos LF → CRLF; o conteúdo versionado não muda.
5. **Testes TLS:** permanecem 3 SKIP sem `ssl = on` e sem certificado temporário,
   comportamento documentado.
6. **Backups antigos (10–12/12):** quatro diretórios sem manifesto; os quatro
   backups/snapshots recentes com manifesto cobrem a preservação atual.

## 12. Custo

- **Custo total: R$ 0,00.**
- Nenhum serviço, API, dependência ou recurso pago foi utilizado.
- Nenhuma publicação externa foi realizada.
