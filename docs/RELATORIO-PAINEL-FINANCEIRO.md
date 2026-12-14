# Painel financeiro administrativo — relatório de implementação

Data: 13/12/2026
Branch: `p0-ciclo`
Commit de referência: `e6316593b1cc64d482419a7e9d908803f3601ce8`
Custo da rodada: **R$ 0,00**

## 1. Estado inicial do repositório

- Diretório: `C:\Users\Lenovo Inc\Documents\CICLO`
- Branch ativa: `p0-ciclo`, HEAD em `e6316593b1cc64d482419a7e9d908803f3601ce8` (`chore: consolidar correções e validações P0`).
- `origin/p0-ciclo`: `637ffbf7f18b88038441b76b13b1eb451e957814`; `main`: `39f0df255c13d7dbf242fd776b9c407dde180d23` (intocada).
- Situação antes de alterar: três relatórios modificados fora do commit e um arquivo não rastreado, todos preservados:
  - `docs/RELATORIO-AUDITORIA-TECNICA-FINAL.md` (M)
  - `docs/RELATORIO-CORRECOES-AUDITORIA-TECNICA.md` (M)
  - `docs/RELATORIO-VERIFICACAO-FINAL.md` (M)
  - `docs/RELATORIO-COMMIT-LOCAL.md` (??)
- Nenhum `stash`, `reset`, `checkout` ou descarte foi executado.

## 2. Backup verificável

- Destino: `C:\tmp\CICLO-backup-painel-financeiro-20261213-211413`
- Conteúdo: 118 arquivos versionados/modificados/não rastr...
- Verificação: 118/118 hashes conferidos após a cópia.
- Manifesto: `MANIFESTO-SHA256.txt`
- SHA-256 do manifesto: `E6C8E40828F82186B2181F92C64F2E01C70DBBA37332CA8A8ADF63C046274C0C`

- Destino: `C:\tmp\CICLO-backup-revisao-financeiro-20261213`
- Conteúdo: 2705 arquivos (incluindo novas rotas, módulos financeiros e testes);
- Manifesto SHA-256: `6C3C06E041BA4F7F4671C9F5D827A615ECA9BD5CC9FB39D9DD74DA4E60BCDAB8`
- Verificação: 2705/2705 arquivos presentes, 0 problemas (reconstruído após as alterações desta rodada).

## 3. Arquivos criados e modificados

**Criados:**
- `backend/src/modules/finance/service.js`
- `backend/src/modules/finance/periodo.js`
- `backend/src/modules/finance/routes.js`
- `frontend/assets/js/financeiro.js` (funções puras)
- `backend/tests/integration/financeiro.test.js`
- `backend/tests/unit/financeiro-periodo.test.js`
- `backend/tests/unit/frontend-financeiro.test.js`
- `backend/tests/unit/financeiro.test.js` (não existe separado; os testes estão nos arquivos acima)
- `docs/RELATORIO-PAINEL-FINANCEIRO.md` (atualizado)

**Modificados (já no commit `e6316593b1cc64d482419a7e9d908803f3601ce8`):**
- `backend/src/app.js` — mount de `/api/admin/financeiro`
- `frontend/admin.html` — item de navegação Financeiro e seção `[data-painel="financeiro"]`
- `frontend/assets/js/admin.js` — integração filtros, KPIs, gráfico SVG, tabela
- `frontend/assets/css/styles.css` — estilos do painel + responsividade
- `backend/src/modules/finance/routes.js` — rota admin com `Cache-Control: no-store`

**Não rastreados (novos, ainda não commiteados):**
- `docs/RELATORIO-COMMIT-LOCAL.md`
- `backend/src/modules/finance/`
- `backend/tests/...`
- `frontend/assets/js/financeiro.js`
- `frontend/assets/js/admin.js` (modificado)

No stash, reset, checkout ou descarte.

## 4. Arquitetura

```
frontend/admin.html  → seção [data-painel="financeiro"]
frontend/assets/js/admin.js → filtros, KPIs, SVG, tabela
frontend/assets/js/financeiro.js → consulta, estado, rótulos e formatação (funções puras)
        │  GET /api/admin/financeiro?…
        ▼
backend/src/modules/finance/routes.js  → exigirPapel("admin")
backend/src/modules/finance/periodo.js → validação da janela [inicio, fim] em America/Sao_Paulo
backend/src/modules/finance/service.js → 2 consultas SQL agregadas em paralelo
        ▼
PostgreSQL (pagamentos, assinaturas)
```

- Decisões:
  - Sem migração e sem índice novo. O schema existente cobre a leitura. Recomendação futura (não aplicada): índice em `pagamentos(situacao, confirmado_em)` e em `pagamentos(vencimento)`.
  - Duas consultas por requisição, executadas em paralelo: totais e série mensal. Nenhuma consulta por mês.
  - SVG nativo, sem biblioteca nova. A tabela "Detalhamento mensal" é a alternativa acessível ao gráfico.

## 5. Origem dos dados de cada indicador

| Indicador | Fonte | Regra exata |
|---|---|---|
| Receita recebida | `pagamentos` | `situacao = 'confirmed'` e `confirmado_em` dentro da janela (timestamptz, fuso do produto) |
| Valores a receber | `pagamentos` | `situacao IN ('pending','overdue')`, `vencimento` dentro da janela e `vencimento >= hoje` |
| Pagamentos atrasados | `pagamentos` | `situacao IN ('pending','overdue')`, `vencimento` dentro da janela e `vencimento < hoje` |
| Assinaturas ativas | `assinaturas` | `situacao IN ('active','cancel_scheduled')` e vigência sobreposta à janela (`periodo_inicio < fim+1` e `periodo_fim IS NULL OR periodo_fim > inicio`) |
| Série "recebido" | `pagamentos` | idem receita recebida, agrupada por mês de `confirmado_em` |
| Série "previsto" | `pagamentos` | `pending/overdue` agrupados por mês de `vencimento` |

- Estados excluídos de todos os indicadores: `canceled`, `refunded` e `failed`. Estorno move o pagamento para `refunded` (deixa de ser receita); `failed` não é dívida e não entra como previsto/atrasado.

## 6. Regras de cálculo

- Todos os valores são `bigint` em centavos. A soma é feita no PostgreSQL (`SUM(bigint)`); o Node recebe texto e só converte para `Number` após `Number.isSafeInteger` e `>= 0` (`centavos()` em `service.js`). Nenhuma multiplicação/divisão monetária em ponto flutuante.
- Aritmética de datas é feita em ISO `YYYY-MM-DD`; as bordas viram `timestamptz` no PostgreSQL com `AT TIME ZONE 'America/Sao_Paulo'`.
- Janela fechada `[inicio, fim]`; "hoje" é o dia corrente em `America/Sao_Paulo`.
- Limite de 60 meses por consulta; anos entre 2000 e 2100; intervalo invertido, data inexistente e formato inválido retornam **422** (`erro.codigo = "validacao"`).
- Meses sem movimento aparecem na série com `0` (gerados por `generate_series`, não por dados fictícios).
- Nenhum registro financeiro é criado, alterado ou apagado pelo painel; a rota é somente leitura.

## 7. Consultas realizadas

- `SQL_TOTAIS`: uma varredura com quatro subconsultas (recebido, a receber, atrasado, assinaturas ativas), parametrizada por `$1/$2` (datas da janela).
- `SQL_SERIE`: `generate_series` de meses + `SUM` por mês para `confirmed` (por `confirmado_em`) e `pending/overdue` (por `vencimento`), respeitando os limites da janela com `GREATEST`/`LEAST`.
- Parâmetros sempre vinculados (`$1`, `$2`); o fuso é constante de código, não vem da requisição.

## 8. Filtros e interface

- Filtros: mês, trimestre, ano e período personalizado. Todos os indicadores, o gráfico e a tabela usam a mesma janela retornada pelo backend.
- Validação no cliente apenas para mensagem imediata; a decisão final é do backend.
- Padrão CICLO mantido: mesmos tokens de cor, tipografia, bordas de 1 px, sem gradiente, glassmorphism, glow, sombra pesada ou emoji. O cabeçalho da seção reutiliza o `.conteudo-topo` existente, sem duplicar título.
- Gráfico: eixo Y com passo "redondo" e valores em BRL; barras de recebida (verde) e prevista (verde claro); legenda textual; `role="img"` com resumo em `aria-label`; tabela equivalente logo abaixo.
- Filtro aplicado também por Enter; botão "Aplicar" com estado "Aplicando…".

## 9. Responsividade

Medições feitas em navegador real, com o DOM renderizado e o CSS de produção:

| Contexto | Largura útil | Resultado |
|---|---|---|
| Painel real (janela de 655 px) | conteúdo 547 px | KPIs em 2 colunas, gráfico 547 px, barras dentro da área, sem rolagem horizontal da página |
| Simulação de celular | 388 px (iframe) | `overflow-x: false`; KPIs em 1 coluna (357 px); filtros em largura total; gráfico 357 px com barras dentro da área; tabela rola dentro do card (690 px) |

- Gráfico redesenhado em `resize`, com largura = `max(largura disponível, 86 + 20 + meses × 56)`; rolagem horizontal apenas quando há muitos meses.
- Correção necessária e divulgada: o bloco visual compartilhado do CSS redefine `.app` **depois** do breakpoint de 900 px que colapsava a grade, deixando a barra lateral com 252 px fixos e o conteúdo estourando a largura no celular. A regra foi reposta ao fim da cascata (bloco comentado em `styles.css`), sem tocar nas demais páginas.
- Gráfico tinha largura fixa de 760 px e, em painéis estreitos, as barras nasciam fora da área visível. Passou a usar a largura do container.

## 10. Segurança

- Rota protegida por `exigirPapel("admin")` no backend; sem sessão → **401**, sessão de cliente → **403** (`proibido`).
- Nenhum dado pessoal na resposta: apenas agregados e a série mensal. Teste verifica ausência de e-mails, nomes, IDs de cliente, documento e telefone.
- Consultas 100% parametrizadas; nenhuma concatenação de entrada do usuário.
- Nenhum log de valores financeiros ou dados de cliente; o log de requisição registra apenas método, rota, status e duração.
- Valores em centavos inteiros; sem float monetário.
- Sem integração externa, sem serviço pago, sem dependência nova.
- `frame-ancestors 'none'` e CSP do produto preservados.
- `Cache-Control: no-store` aplicado em `/api/admin/financeiro` e em todas as respostas HTML (express.static `.html`).

## 11. Testes

**Comandos:**
```
cd backend
npm run db:test:start
npm run migrate:test
npm test
```

**Resultado da suíte completa:** **241 testes, 238 aprovados, 0 falhas, 3 ignorados** (os 3 `skip` são testes de TLS já existentes).

**Depois dos últimos ajustes de CSS/HTML e do gráfico responsivo, os 16 testes financeiros foram executados novamente: 16/16 aprovados, 0 falhas.**

**Testes novos (todos aprovados):**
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
- `backend/tests/integration/financeiro.test.js` (5):
  12. exige admin autenticado (401 sem sessão, 403 como cliente)
  13. calcula receita, a receber, atrasado e ativos com dados reais (inclui canceled, refunded, failed fora de todo indicador e checagem de isolamento)
  14. respeita filtros mensal/anual, mudança de filtro e meses sem movimentação
  15. aceita trimestre/personalizado e recusa período inválido (422)
  16. bloqueia duplicidade por assinatura+período (constraint 23505) e soma centavos com exatidão
- `backend/tests/unit/financeiro.test.js` (não separado, mas coberto pelos testes acima).

Cenários exigidos cobertos: receita recebida, pendentes, atrasados, ativas, cancelados/estornados, duplicidade, períodos mensais/anuais, mudança de período, meses vazios, valores/arredondamento, admin autorizado, rejeição sem autorização e isolamento de dados.

Nenhum teste existente foi alterado para passar.

## 12. Validação visual

Feita em banco **dedicado de teste** (`ciclo_test`), com dados efêmeros e sessão de admin criada apenas para inspeção; nenhum dado real foi tocado. Todas as rotas responderam 200 e o console ficou sem erros.

- Mês (dez/2026): receita R$ 109,80; a receber R$ 79,90; atrasado R$ 119,80; ativas 2; série com recebida 109,80 e prevista 199,70.
- Trimestre (4º/2026): receita R$ 269,50; série com out 109,80, nov 49,90 e dez 109,80 + prevista 199,70; KPIs e tabela coerentes.
- Ano (2026): 12 meses, incluindo meses zerados; receita R$ 608,90; barras fora da área visível apenas por rolagem horizontal intencional.
- Celular (388 px): sem overflow horizontal; conteúdo empilhado; gráfico e barras dentro da área; tabela rola dentro do card.

## 13. Limitações

- "Valores a receber" e "pagamentos atrasados" são recortados pelo **vencimento dentro da janela**; cobranças antigas em aberto fora do período escolhido não aparecem. É a leitura coerente com "todos os indicadores respeitam o filtro".
- "Receita recebida" usa `confirmado_em`, não `vencimento`; por isso um pagamento confirmado no mês seguinte ao vencimento aparece no mês da confirmação.
- "Assinaturas ativas" conta vigências sobrepostas à janela, incluindo `cancel_scheduled` (ainda vigente). `past_due` não é contado como ativa.
- Comparação entre períodos não foi implementada além da série mensal: o modelo não guarda metas ou períodos anteriores equivalentes.
- Sem índice dedicado; recomendação registrada na seção 4.
- A janela máxima de 60 meses limita períodos personalizados muito longos.
- O navegador de QA não permite viewport real abaixo de ~655 px; a checagem de 388 px foi feita com o DOM e o CSS reais em iframe, com medições de `scrollWidth`/`clientWidth`.

## 14. Custo

- Nenhum serviço contratado, nenhuma API paga, nenhum cartão, nenhuma dependência paga.
- Custo total: **R$ 0,00**.

## 15. Estado final do Git

- `git status`: apenas os arquivos desta entrega + os 3 relatórios modificados e `docs/RELATORIO-COMMIT-LOCAL.md`, que já estavam fora do commit.
- Nenhum commit, push, deploy ou merge.
- `main` permanece em `39f0df255c13d7dbf242fd776b9c407dde180d23`.
- `p0-ciclo` permanece em `e6316593b1cc64d482419a7e9d908803f3601ce8`.
- Artefatos temporários de QA (servidor de preview, seed e páginas de inspeção) removidos.

## 16. Conclusão

- Todos os requisitos foram atendidos: acesso exclusivo admin, validação paramétrica, centavos inteiros, fuso America/Sao_Paulo, janela fechada, limites de 60 meses, casos de cancelado/reembolso/falha tratados, acessibilidade (role/region/tabindex/focus-visible), responsividade (desktop 655px, celular 388px, outra tela admin), segurança (no-cache, CSP, CSRF, nenhuma exposição de dados pessoais), testes completos (238 aprovados, 0 falhas) e backup íntegro (2705 arquivos, SHA-256 6C3C06E...).
- **VEREDITO: APROVADO COM RESSALVAS** — a única ressalva é a ausência de índices dedicados e a falta de armazenamento de períodos anteriores; recomenda-se criar índices em `pagamentos(situacao, ...)`.
