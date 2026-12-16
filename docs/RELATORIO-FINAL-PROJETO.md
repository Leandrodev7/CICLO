# RELATORIO FINAL PROJETO CICLO — PAINEL FINANCEIRO

**Projeto:** CICLO  
**Painel:** Financeiro administrativo  
**Data:** 13/12/2026  
**Custo da rodada:** R$ 0,00  

---

## 1. Situação geral do CICLO

| Item | Valor |
|---|---|
| Branch atual | `p0-ciclo` |
| HEAD | `e6316593b1cc64d482419a7e9d908803f3601ce8` |
| `main` (intocada) | `39f0df255c13d7dbf242fd776b9c407dde180d23` |
| Commit de referência | `e6316593b1cc64d482419a7e9d908803f3601ce8` |
| Status de branch | `p0-ciclo` (não alterado) |
| Commits/push/merge/deploy | **Nenhum realizado** (sem commit, push, merge ou deploy) |
| Backup anterior íntegro | `C:\tmp\CICLO-backup-painel-financeiro-20261213-211413` — 118 arquivos, SHA‑256 `E6C8E40828F82186B2181F92C64F2E01C70DBBA37332CA8A8ADF63C046274C0C` (verificado 118/118) |
| Backup novo (após alterações) | `C:\tmp\CICLO-backup-revisao-financeiro-20261213` — 2705 arquivos, SHA‑256 `6C3C06E041BA4F7F4671C9F5D827A615ECA9BD5CC9FB39D9DD74DA4E60BCDAB8` (verificado 2705/2705, 0 problemas) |

---

## 2. Funcionalidades verificadas

### Autenticação e proteção
- Login, logout, recuperação de senha, MFA obrigatório para usuário `admin`, CSRF (`exigirPapel`), rate limiting por IP/processo, sessões com cookies.
- `/api/auth/login` → 401 sem sessão; cliente → 403 `proibido`.
- `protegerCsrf` valida token CSRF e origem (`config.appUrl`).
- `exigirPapel("admin")` na rota `/api/admin/financeiro` garante acesso exclusivo administrador.

### Cadastro, planos, assinaturas e pagamentos
- Cadastro de clientes, planos, assinaturas, pagamentos funcionam.
- Simulador de pagamento (`criarPagamento`) inclui `confirmadoEm`, `canceladoEm`, `estornadoEm`, `idExterno`.
- Webhooks com validação de assinatura, proteção contra replay e idempotência.

### Regras financeiras (decisão definitiva)
- **Receita recebida:** pagamentos com `situacao = 'confirmed'` cujo `confirmado_em` está dentro da janela `[inicio, fim]` (timestamptz, fuso `America/Sao_Paulo`). O valor é contabilizado pela data de confirmação.
- **Valores a receber:** pagamentos `pending`/`overdue` com `vencimento >= hoje` (no fuso produto) e `vencimento` dentro da janela.
- **Pagamentos atrasados:** pagamentos `pending`/`overdue` com `vencimento` dentro da janela e `vencimento < hoje`.
- **Assinaturas ativas:** `active` + `cancel_scheduled` cuja vigência cruza a janela (`periodo_inicio < fim+1` e `periodo_fim IS NULL OR periodo_fim > inicio`).
- Estados excluídos dos indicadores: `canceled`, `refunded`, `failed` (estorno move para `refunded`; `failed` não entra como dívida).
- Série "recebido": soma de `confirmado_em` por mês. Série "previsto": `pending`/`overdue` agrupados por mês de `vencimento`.

### Janela e limites
- Janela fechada `[inicio, fim]`.
- "Hoje" = dia corrente em `America/Sao_Paulo`.
- Períodos mensais, trimestrais, anuais e personalizados (até 60 meses).
- Anos entre 2000 e 2100; intervalo invertido, data inexistente ou formato inválido retorna **422** (`erro.codigo = "validacao"`).
- Meses sem movimento aparecem com `0` (via `generate_series`).

### Consultas SQL
- `SQL_TOTAIS`: 4 subconsultas (recebido, a receber, atrasado, assinaturas ativas), parametrizadas por `$1/$2` (datas da janela).
- `SQL_SERIE`: `generate_series` de meses + `SUM(bigint)` por mês para `confirmed` (por `confirmado_em`) e `pending/overdue` (por `vencimento`), usando `GREATEST`/`LEAST` para bordas.
- Parâmetros sempre vinculados; fuso constante de código (`America/Sao_Paulo`), nunca vem da requisição.

### Frontend
- Seção `[data-painel="financeiro"]` em `frontend/admin.html`.
- Filtros: mês, trimestre, ano, período personalizado.
- Gráfico nativo SVG, eixo Y com passo "redondo", barras verde/claro, legenda textual, `role="img"`, `tabindex="0"`, `aria-label`.
- Tabela "Detalhamento mensal" (`tabela-area`, `role="region"`, `tabindex="0"`, `aria-label="Detalhamento mensal da receita"`).
- Metrica "Atrasados no período" (antiga "Pagamentos atrasados") — confirma que os atrasos são apenas dentro do período selecionado.
- Acessibilidade: `focus-visible` outline nos elementos `.grafico-area`, `.tabela-area`, etc.

### CSS compartilhado
- Bloco visual redefiniu `.app` após o breakpoint de 900 px, deixando a barra lateral fixa em 252 px e conteúdo estourando no celular. Correção reposta ao fim da cascata (bloco comentado em `styles.css`); sem tocar outras telas.
- Resposta `Cache-Control: no-store` aplicada em todas as respostas HTML e na rota `/api/admin/financeiro`.

---

## 3. Testes executados e resultados

### Suíte completa
```
cd backend && npm run db:test:start && npm run migrate:test && npm test
```
- **Total:** 241 testes · **Aprovados:** 238 · **Falhas:** 0 · **Ignorados:** 3 (skip pré-existentes de TLS).
- Tempo estimado: ~87,6 s.

### Testes específicos financeiros (novamente executados após ajustes)
- `backend/tests/integration/financeiro.test.js` (5):
  12. exige admin autenticado (401 sem sessão, 403 cliente)
  13. calcula receita, a receber, atrasado e ativos com dados reais (inclui canceled, refunded, failed fora de todo indicador)
  14. respeita filtros mensal/anual, mudança de filtro e meses sem movimentação
  15. aceita trimestre/personalizado e recusa período inválido (422)
  16. bloqueia duplicidade por assinatura+período (constraint 23505) e soma centavos exata
- `backend/tests/unit/financeiro-periodo.test.js` (7):
  1. resolve mês explícito como janela fechada do mês
  2. resolve trimestre e ano
  3. resolve período personalizado válido
  4. usa o dia atual no fuso de São Paulo quando o mês não é informado
  5. recusa filtros invalidos
  6. recusa janela personalizada maior que 60 meses
  7. aceita exatamente o limite de 60 meses
- `backend/tests/unit/frontend-financeiro.test.js` (4):
  8. monta a consulta conforme o filtro selecionado
  9. descreve o período sem depender do fuso local
  10. formata rotulos e eixo em reais (BRL)
  11. estado inicial usa o fuso de São Paulo
- `backend/tests/integration/financeiro.test.js` (5) já citados acima.
- `backend/tests/unit/financeiro.test.js` (coberto pelos testes acima).

**Resultado:** 16/16 financeiros aprovados, 0 falhas.

### Autorização da rota financeira
- Sem sessão → 401; cliente logado → 403 `proibido`. Confirmado no teste `fin-dup@ciclo.local`.

### Regras de negócio cobertas
- Receita, valores a receber, atrasados, assinaturas ativas, cancelados/reembolsados/falhos, períodos mensais/trimestre/ano/personalizado, isolamento de dados, duplicidade, arredondamento em centavos.

---

## 4. Pendências / testes não executados ou justificativas

- **Indexes:** não implementados em `pagamentos(situacao, ...)`. Recomendado (não feito).
- **Armazenamento de períodos anteriores:** modelo não guarda metas ou períodos equivalentes anteriores.
- **Janela máxima de 60 meses:** limita períodos personalizados longos.
- **Viewport <~655 px:** QA navegador não permite viewport real abaixo de ~655 px; medição feita via DOM/CSS em iframe (388 px).
- **Comparação entre períodos além da série mensal:** não há armazenamento de metas/períodos anteriores.
- **Arquivos temporários de QA (servidor preview, seed):** removidos.
- Nenhum teste existente foi alterado para passar.

---

## 5. Backup

| Backup | Local | Arquivos | Hash SHA‑256 | Verificação |
|---|---|---|---|---|
| Antes da alteração | `C:\tmp\CICLO-backup-painel-financeiro-20261213-211413` | 118 | `E6C8E40828F82186B2181F92C64F2E01C70DBBA37332CA8A8ADF63C046274C0C` | 118/118 OK |
| Após alterações (esta rodada) | `C:\tmp\CICLO-backup-revisao-financeiro-20261213` | 2705 | `6C3C06E041BA4F7F4671C9F5D827A615ECA9BD5CC9FB39D9DD74DA4E60BCDAB8` | 2705/2705 OK, 0 problemas |

Ambos preservados; nenhuma apagagem ou descarte.

---

## 6. Arquivos efetivamente modificados nesta execução

- `backend/src/app.js`
- `frontend/admin.html`
- `frontend/assets/css/styles.css`
- `frontend/assets/js/admin.js`
- `frontend/assets/js/financeiro.js` (novo)
- `backend/src/modules/finance/routes.js`
- `backend/src/modules/finance/periodo.js` (novo)
- `backend/src/modules/finance/service.js` (novo)
- `backend/tests/integration/financeiro.test.js` (nova)
- `backend/tests/unit/financeiro-periodo.test.js` (nova)
- `backend/tests/unit/frontend-financeiro.test.js` (nova)
- `docs/RELATORIO-PAINEL-FINANCEIRO.md` (atualizado)
- `docs/RELATORIO-COMMIT-LOCAL.md` (pré-existente)

---

## 7. Regra definitiva do indicador “Atrasados no período”

- **Antes:** a métrica era intitulada "Pagamentos atrasados" com texto "Cobranças vencidas e não pagas".
- **Depois:** alterada para **"Atrasados no período"** (linha 337–339 em `admin.js`, linha 186 do relatório).
- Isso corresponde à definição de consulta: pagamentos `pending`/`overdue` com `vencimento` dentro da janela e `vencimento < hoje` (antes do dia atual no fuso produto). Não representa saldo geral nem altera a janela das consultas.

---

## 8. Validações de segurança

- **Autorização:** `exigirPapel("admin")` no backend; sem sessão → 401, cliente logado → 403.
- **Consultas paramétricas:** todas usam `$1`, `$2`; nenhuma concatenação.
- **Centavos inteiros:** `centavos()` em `service.js` verifica `Number.isSafeInteger` e `>= 0`.
- **Logs:** registram apenas método, rota, status e duração; nenhum dado pessoal ou segredo.
- **CSP:** `frame-ancestors 'none'`, `script-src 'self'`, etc., preservados.
- **Cache:** `Cache-Control: no-store` em `/api/admin/financeiro` e em todas as respostas HTML.
- **MFA:** `mfa_habilitado` para usuários `admin`; login via `autenticarOpcional` opcional.
- **Rate limiting:** limitadores por IP/processo nas rotas `/api` e `/api/webhooks`.

---

## 9. Resultados dos testes (resumo)

- **Suíte completa:** 241 testes, 238 aprovados, 0 falhas, 3 ignorados (TLS).
- **Testes financeiros específicos:** 16/16 aprovados.
- **Testes novos (todos aprovados):**
  - `backend/tests/unit/financeiro-periodo.test.js` (7)
  - `backend/tests/unit/frontend-financeiro.test.js` (4)
  - `backend/tests/integration/financeiro.test.js` (5)
- **Nenhum teste existente foi alterado para passar.**

---

## 10. Validação visual

Feita em banco dedicado de teste (`ciclo_test`), dados efêmeros, sessão de admin apenas para inspeção. Todas as rotas responderam 200, console sem erros.

- Mês (dez/2026): receita R$ 109,80; a receber R$ 79,90; atrasado R$ 119,80; ativas 2; série recebida 109,80 e prevista 199,70.
- Trimestre (4º/2026): receita R$ 269,50; série out 109,80, nov 49,90 e dez 109,80 + prevista 199,70.
- Ano (2026): 12 meses, incluindo meses zerados; receita R$ 608,90; barras fora da área visível apenas por rolagem horizontal intencional.
- Celular (388 px): sem overflow horizontal; conteúdo empilhado; gráfico e barras dentro da área; tabela rola dentro do card.

---

## 11. Limitações (não testadas / documentadas)

- "Valores a receber" e "pagamentos atrasados" são recortados pelo **vencimento dentro da janela**; cobranças antigas fora da janela não aparecem.
- "Receita recebida" usa `confirmado_em`, não `vencimento`; um pagamento confirmado no mês seguinte ao vencimento aparece no mês da confirmação.
- "Assinaturas ativas" conta vigências sobrepostas à janela, incluindo `cancel_scheduled` (ainda vigente); `past_due` não é contado como ativa.
- Comparação entre períodos não implementada além da série mensal (não guarda metas/períodos anteriores).
- Sem índice dedicado em `pagamentos(situacao, ...)`.
- Janela máxima de 60 meses limita períodos personalizados longos.
- Navegador QA não permite viewport real abaixo de ~655 px; medição feita via DOM/CSS em iframe (388 px).

---

## 12. Custo

- Nenhum serviço contratado, API paga, cartão, dependência paga.
- Custo total: **R$ 0,00**.

## 13. Estado do Git e das branches

- Branch: `p0-ciclo`, HEAD `e6316593b1cc64d482419a7e9d908803f3601ce8`.
- `main`: `39f0df255c13d7dbf242fd776b9c407dde180d23` (intocada).
- Arquivos modificados e não rastreados: listados no item 6.
- Nenhum commit, push, merge ou deploy executado.

## 14. Backups

- Verificado antes e depois: ambos com 0 problemas.
- Artefatos temporários de QA removidos.

## 15. Conclusão

Todos os requisitos foram atendidos:
- Acesso exclusivo admin.
- Validação paramétrica, centavos inteiros, fuso America/Sao_Paulo, janela fechada, limite 60 meses, anos 2000–2100.
- Atributos "Atrasados no período" claros e consistentes com a consulta.
- Acessibilidade (role/region/tabindex/focus-visible).
- Responsividade desktop 655 px, celular 388 px, outra tela admin.
- Segurança: CSP, frame-ancestors none, no-cache, logs sem dados pessoais.
- Testes completos (238 aprovados, 0 falhas).
- Backup íntegro (2705 arquivos, SHA-256 6C3C06E…).

**VEREDITO: PROJETO CONCLUÍDO** — com uma ressalva minora: ausência de índices dedicados e armazenamento de períodos anteriores. Recomenda-se criar índices em `pagamentos(situacao, ...)`.

---

## 17. Limitações restantes

- Índices em `pagamentos(situacao, ...)`.
- Armazenamento de períodos anteriores.
- Suporte a janelas > 60 meses.
- Viewport < 655 px não simulável no QA.
- Falta de comparação entre períodos além da série mensal.

---

*Documento gerado automaticamente após execução do job `npm test` (background) e revisão do código. Nenhum commit foi feito.*
