# Relatório de validação da autenticação — CICLO

**Data:** 14/12/2026  
**Escopo:** cópia de prova `C:\tmp\CICLO-cloudflare-prova-20261214-115056`. Nenhuma operação foi feita no projeto `Documents\CICLO`, em produção, no Cloudflare Tunnel ou em deploy.

## Banco de teste e isolamento

- Inicialmente não havia `.env.test`, `.pgdata` nem PostgreSQL ouvindo nas portas 5432/5433; o serviço global PostgreSQL 18 estava parado.
- Foi criado um cluster PostgreSQL 18 novo e exclusivo em `.pgdata`, com SCRAM e escuta apenas em `127.0.0.1:5433`.
- Foi criado o banco vazio `ciclo_test` com a role `ciclo_app`. A consulta de privilégios confirmou que a role não é superuser, não cria bancos ou roles, não replica e não tem `BYPASSRLS`.
- As seis migrations (`0001_auth.sql` a `0006_checkout_token.sql`) foram aplicadas. A consulta somente leitura confirmou 6 registros de migration e 12 tabelas.
- O cluster válido foi parado após os testes; `.pgdata` e `ciclo_test` permanecem no diretório da cópia e podem ser reabertos com `npm run db:test:start` em `backend/`.
- `.env.test` contém credenciais aleatórias apenas para o banco local; `.env.admin` é local, ignorado e com ACL restrita. Nenhum segredo foi incluído neste relatório.

### Conta de teste

Usei exclusivamente os helpers de fixture que já existiam em `backend/tests/helpers/fixtures.js`. Eles criam e-mail/senha descartáveis e hash Argon2id dentro do banco recém-criado; o fixture admin também gera o segredo TOTP durante a execução. Não consultei nem alterei usuários reais, não reutilizei credenciais de produção e não inventei credenciais para um login manual. As contas pertencem apenas aos testes no `ciclo_test`.

## Testes aprovados

- **Autenticação:** `node --env-file=.env.test --test --test-concurrency=1 tests/integration/auth.test.js` — 11 aprovados, 0 reprovados, exit code 0.
  - Cliente: senha incorreta recusada com resposta genérica; senha fixture válida aceita; cookie emitido; `/api/auth/me` confirmou sessão em requisição seguinte.
  - Admin: login exigiu MFA; código inválido e repetido foram recusados; TOTP válido liberou a rota administrativa.
  - Cookies: sessão `HttpOnly` e `SameSite=Strict`; CSRF não é `HttpOnly` para que o frontend envie o token; flags verificadas pelo teste de integração.
  - CSRF: mutação sem token e origem indevida recusadas; mutação com token/origem corretos aceita.
  - Logout: revoga a sessão e impede sua reutilização.
- **Origem:** teste HTTP local confirmou `GET /entrar` com `Origin: http://localhost:3000` em HTTP 200 e origem externa em HTTP 403.
- **Redirecionamentos do frontend:** 8 verificações da função efetivamente usada por `login.js` passaram: destinos padrão de cliente/admin, retorno permitido, bloqueio de rota admin para cliente, bloqueio de `//externo` e de retorno para `/entrar`, e chamada de navegação.
- **Unitários:** `npm run test:unit -- --test-reporter=dot` — 150 aprovados, 0 reprovados, 3 ignorados.
- **Migrations e integridade do usuário do banco de teste:** confirmadas por `npm run migrate:test` e consulta somente leitura de `ciclo_test`.

## Testes reprovados

A suíte completa de integração (`npm run test:integration`) terminou com 90 aprovados, 3 reprovados e 0 ignorados. As três falhas são assertions de mensagens de erro de constraint que procuram termos em inglês, mas o PostgreSQL 18 instalado responde em português:

1. `evento do provedor tem unicidade por provedor e identificador externo`.
2. `chave de idempotencia e unica por usuario`.
3. `cliente nao pode manter duas assinaturas abertas`.

A resposta do banco informa violação de unicidade; a reprovação é na comparação textual localizada dos testes, fora do fluxo de autenticação. Não alterei esses testes nem o idioma do banco nesta tarefa.

## Retomada da validação em 14/12/2026

Ao retomar a cópia de prova, confirmei que os três testes citados acima já usam a validação estável por código PostgreSQL `23505`, em vez de comparar texto localizado da constraint:

- evento do provedor;
- chave de idempotência;
- assinatura aberta por cliente.

Reexecução realizada em `backend/`: `npm run test:integration`.

Resultado: 93 testes aprovados, 0 reprovados, exit code 0. Portanto, as três falhas históricas não existem mais no estado atual da cópia.

## Não executados / pendências

- Login manual com uma conta real ou conta de teste preexistente: não executado. Não foi fornecida uma credencial real de teste, e nenhuma foi criada manualmente.
- Navegação da tela em um browser real com formulário preenchido: não executada. Os fluxos HTTP foram exercitados pela suíte de autenticação; os destinos do frontend foram verificados em harness isolado.
- Login contra banco de desenvolvimento/produção: deliberadamente não executado para preservar dados reais.
- Cloudflare Tunnel: não usado; a autenticação foi testada diretamente no Express local. A falha de `cert.pem` do Tunnel é independente.

## Arquivos e estado final

- Fontes de autenticação: sem alterações nesta etapa.
- Arquivos locais novos: `backend/.env.test`, `backend/.env.admin` e o cluster ignorado `.pgdata` com o banco `ciclo_test`.
- Relatório: `docs/RELATORIO-VALIDACAO-AUTENTICACAO.md`.
- Backup atualizado antes de preparar o banco: `C:\tmp\CICLO-cloudflare-prova-20261214-115056-backup-validacao-auth-20261214` — 973 arquivos conferidos.
- Uma tentativa inicial de `initdb`, interrompida antes de qualquer conexão, foi preservada separadamente em `.tmp/pgdata-initdb-nao-verificado`. Está inativa, não contém dados da aplicação e não deve ser usada; o cluster válido é somente `.pgdata`.
- Nenhum commit, push ou deploy foi realizado.

### Reexecução segura

A partir de `backend/`, execute `npm run db:test:start`, `npm run migrate:test`, `node --env-file=.env.test --test --test-concurrency=1 tests/integration/auth.test.js` e `npm run db:test:stop`. O guard do projeto restringe a limpeza dos testes a `127.0.0.1:5433/ciclo_test`.