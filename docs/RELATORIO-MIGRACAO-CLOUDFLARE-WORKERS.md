# Relatorio da migracao para Cloudflare Workers

**Data:** 14/12/2026
**Escopo:** copia `C:\tmp\CICLO-cloudflare-prova-20261214-115056`
**Projeto original:** nao alterado
**Deploy:** nao realizado
**Custos:** nenhum recurso pago ou contratado

## Resumo executivo

Foi iniciado e validado localmente um caminho de execucao Cloudflare Workers usando Hono, Cloudflare D1 e o runtime `workerd` do Wrangler. A autenticacao critica, sessoes, MFA, CSRF, cookies, autorizacao de papeis e operacoes essenciais de clientes, planos e assinaturas foram exercitadas contra D1 local.

O projeto legado Express/PostgreSQL continua presente e operacional. Ele nao foi removido e nao foi usado como banco exposto ao Worker.

Esta etapa nao deve ser declarada como migracao completa: nao foi disponibilizado um recurso D1 remoto ou conta Cloudflare para validar persistencia remota e nao foram reescritas todas as rotas administrativas, financeiras, webhooks e checkout para D1.

## Backup

Antes das modificacoes foi criado:

`C:\tmp\CICLO-cloudflare-prova-20261214-115056-backup-workers-20261214`

O backup contem 975 arquivos no momento da copia inicial.

## Analise tecnica

### Incompatibilidades do backend atual

- `backend/src/server.js` depende de `app.listen`, `process`, pool PostgreSQL e encerramento por sinais.
- `node:crypto`, `node:net`, `node:path` e `node:fs` aparecem em componentes Node legados.
- Express 5 depende de adaptacao HTTP Node e APIs estaticas nativas.
- `argon2` usa addon nativo, nao adequado ao runtime Workers.
- `pg` usa conexoes TCP Node e nao pode acessar diretamente PostgreSQL fora de um adaptador HTTP/TCP suportado.
- `setInterval` e um worker em loop nao correspondem ao modelo stateless dos Workers.
- `express.static` e `sendFile` precisam ser atendidos por Assets do Cloudflare.

### Express 5

Express nao foi abandonado no backend legado. O novo entrypoint usa Hono porque o framework e compativel diretamente com `Request`, `Response`, `fetch` e o runtime Workers.

### Argon2id

O addon nativo `argon2` permanece no backend PostgreSQL legado.

O entrypoint Workers usa `@noble/hashes/argon2.js`, implementacao pure JavaScript que gera e verifica strings no formato Argon2 PHC:

`$argon2id$v=19$m=19456,t=2,p=1$...`

Assim, hashes criados pelo backend legado continuam no mesmo formato e sao verificaveis no Worker.

### Banco

A arquitetura escolhida para a copia Workers e Cloudflare D1.

Justificativas:

- D1 faz parte do plano gratuito de Workers sem custo obrigatorio.
- Disponibiliza SQLite persistente com binding direto no Worker.
- Permite migrations aplicadas pelo Wrangler.
- Suporta transacoes por batches e statements preparados.
- Nao expoe PostgreSQL a internet.
- Elimina pool TCP, TLS, senha de banco e addon `pg` no runtime Workers.

Limites conhecidos:

- D1 usa SQL SQLite, nao PostgreSQL.
- migracoes existentes com PL/pgSQL, UUID, `timestamptz`, trigges PostgreSQL e extensions nao sao diretamente portaveis.
- integridade deve ser reimplementada com constraints SQLite, indices parciais e batches D1.
- transacoes D1 sao por batch, nao por cursor cliente como `comTransacao` do `pg`.
- a validacao remota depende de D1 criado no painel ou CLI autenticada e nao foi realizada nesta etapa.

PostgreSQL compativel com Workers nao foi escolhido. A restricao de custo zero e a necessidade de nao expor o Postgre local nao permitem usar uma instancia local nem optar por um recurso pago sem decisao e conta do usuario.

## Arquitetura implementada

- Entry point: `backend/src/worker.js`
- Framework: Hono
- Banco: Cloudflare D1
- Migration D1: `backend/migrations/0001_workers.sql`
- Assets: frontend em `frontend/`
- Jobs: Cloudflare Cron Triggers em `backend/wrangler.toml`
- Runtime local: Wrangler 4.173.1
- Testes: Miniflare/Wrangler local e HTTP via Node

O Worker implementa:

- health check;
- login e login com MFA;
- logout;
- sessao por cookie HttpOnly;
- token CSRF;
- origem da aplicacao;
- verificacao de papel admin/cliente;
- usuarios, clientes, planos e assinaturas;
- persistencia D1;
- uniqueness de assinatura aberta;
- encerramento minimo de assinaturas pendentes por cron.

## Autenticacao e seguranca

Preservados no entrypoint Workers:

- hash Argon2id;
- cookie de sessao HttpOnly;
- `SameSite=Strict`;
- cookie `Secure` em ambiente de producao;
- TOTP de seis digitos com janela de 30 segundos;
- CSRF em mutacoes autenticadas;
- comparacao constante para CSRF;
- autorizacao de papel no backend;
- validacao de origem;
- cabecalos CSP, frame, MIME, referrer e permissions;
- D1 para sessao e dados, sem segredo em cookie.

O rate limiting legado em memoria/PostgreSQL nao foi integralmente transferido para D1 nesta etapa. O banco contem `limites_tentativas`, mas o fluxo completo de bloqueios distribuidos por conta/IP ainda exige implementacao final no Worker.

## Jobs

O loop em processo foi substituido por Cron Trigger:

```toml
[triggers]
crons = ["0 * * * *"]
```

O scheduled handler encerra assinaturas pendentes antigas. Recuperacao de eventos, vencimentos de pagamentos e ciclos completos ainda precisam ser traduzidos para D1.

## Frontend

O frontend legado continua consumindo URLs `/api/*`. O Worker foi configurado para servir assets e tratar `/api/*` primeiro. Nao foi necessario alterar os JavaScript atuais para a arquitetura local.

## Arquivos criados ou alterados

- `backend/src/worker.js`
- `backend/wrangler.toml`
- `backend/migrations/0001_workers.sql`
- `backend/scripts/test-workers.mjs`
- `backend/scripts/worker-fixture.mjs`
- `backend/scripts/worker-totp.mjs`
- `backend/tests/workers/worker.test.js`
- `backend/package.json`
- `docs/RELATORIO-MIGRACAO-CLOUDFLARE-WORKERS.md`

Os arquivos foram criados apenas na copia de prova.

## Testes executados

| Comando | Resultado |
|---|---|
| `npm run db:workers:migrate` | migration D1 aplicada localmente |
| `npm run test:workers` | 4 aprovados, 0 reprovados |
| `npm run test:unit -- --test-reporter=dot` | 150 aprovados, 0 reprovados, 3 ignorados |
| `npm run test:integration` | 93 aprovados, 0 reprovados |

A suite Workers confirmou:

- health check D1;
- persistencia D1;
- login valido e invalido;
- cookie de sessao HttpOnly;
- `SameSite=Strict`;
- sessao `/api/auth/me`;
- logout e revogacao;
- CSRF ausente recusado;
- plano criado com CSRF;
- cliente autenticado;
- duplicidade de assinatura recusada;
- autorizacao administrativa;
- MFA obrigatorio e TOTP valido.

## Pendencias bloqueantes

1. Nao existe recurso D1 remoto criado nesta etapa. Persistencia remota nao foi comprovada.
2. Nao houve login Cloudflare nem criacao/deploy de Worker.
3. Rotas completas de clientes, checkout, pagamentos, eventos, webhooks, auditoria e financeiro ainda nao foram portadas integralmente para D1.
4. O simulador de pagamentos existe no backend legado, mas precisa de adaptacao completa para D1 e Cron.
5. O rate limiting distribuido por conta/IP precisa ser concluido em D1.
6. Transacoes e constraints PostgreSQL ainda nao possuem todos os equivalentes SQLite/D1.
7. O e-mail em producao permanece dependente de configuracao externa; nao foi habilitado servico pago.

## Decisao de parada

Nao foi feito deploy, commit, push, criacao de conta ou contratacao de plano. O banco PostgreSQL local foi mantido fechado apos os testes.

Nenhum recurso remoto foi escolhido ou configurado em modo pago.
