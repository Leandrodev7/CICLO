# Runbook de produção — MACCHINA ENGINE

Este documento descreve **como preparar e operar** o MACCHINA ENGINE em produção.
Ele não publica nada: hospedagem, banco de produção, credenciais, DNS e TLS dependem
de decisão e autorização do proprietário.

> Estado do código nesta preparação: revisão de migrations `0006`. Suíte padrão
> (`Ran 371 tests` / `OK (skipped=70)`): **371 executados, 301 aprovados e 70 ignorados**
> (`2026-12-08`). Suíte PostgreSQL opt-in: **371 executados, 371 aprovados e 0 ignorados**
> (`2026-12-08`). Ver `evidencia-validacao-navegador.txt` na pasta de fechamento.

## 1. O que está pronto e o que não está

Pronto no repositório:
- Aplicação FastAPI servindo API em `/api` e frontend estático em `/app`.
- Migrations `0001` a `0006` (`alembic upgrade head` leva o schema a `0006`).
- Autenticação por token opaco (Bearer), sessões com hash no banco, expiração de 30 min.
- RBAC no servidor (17 permissões, papéis `administrador` e `operador`).
- Troca de senha obrigatória para usuários criados pela API de usuários.
- Headers de segurança e CSP aplicados em `backend/app/main.py`.
- CLI de bootstrap/recuperação de administrador (`python -m app.cli`).

Não está pronto / depende do proprietário:
- Hospedagem (servidor, container ou PaaS), domínio `leandrodev7.dpdns.org` e DNS.
- Banco PostgreSQL de produção e as credenciais (roles e senhas).
- TLS/HTTPS real e HSTS (só habilitar após validar HTTPS).
- Política de retenção/LGPD.
- Definição sobre privilégio da role `macchina_teste` (hoje superusuário no ambiente local).
- Tela de histórico de compatibilidade (proposta, não implementada).

**Não declare o domínio funcionando sem um teste externo real.** A validação feita
até aqui foi local, em servidor em memória, sem tocar no PostgreSQL de produção.

## 2. Pré-requisitos

- Python 3.13 (mesma base validada) e `backend/requirements.txt` instalado:
  ```bash
  python -m venv .venv
  .venv/Scripts/pip install -r backend/requirements.txt   # Windows
  ```
- PostgreSQL acessível pela aplicação.
- Variáveis de ambiente definidas **no ambiente** (não no repositório).

## 3. Configuração de ambiente

Copie `backend/.env.example` para `backend/.env` e preencha apenas no servidor.

Recomendado em produção: usar `DATABASE_URL` completa.
```
DATABASE_URL=postgresql+psycopg://USUARIO:SENHA@HOST:PORTA/BANCO
```
- A **mesma** `DATABASE_URL` é usada pelas migrations (`alembic`) e pela aplicação.
- Para separar privilégios, rode as migrations apontando para uma role com DDL e,
  ao subir a aplicação, troque para uma role de aplicação de menor privilégio.
  O código não possui variável separada para isso; a troca é operacional
  (definir `DATABASE_URL` diferente no passo de migration e no passo de execução).
- Nunca comite `.env` nem cole senha em logs, tickets ou histórico de shell.

### 3.1 Roles sugeridas (proposta operacional)
- **Role de migrations** (`macchina_migrator`): dona das tabelas; pode criar/alterar
  schema e rodar `alembic upgrade`.
- **Role da aplicação** (`macchina_app`): `CONNECT` no banco, `USAGE` no schema,
  `SELECT/INSERT/UPDATE/DELETE` nas tabelas e `USAGE/SELECT` nas sequences.
  Não deve ter `CREATE`/`ALTER`/`DROP` nem superusuário.

A aplicação usa `pool_pre_ping=True`; não há pool sizing explícito, então ajuste
conforme o limite de conexões do provedor.

## 4. Banco de dados e migrations

### 4.1 Backup obrigatório antes de migrar
```bash
# exemplo; ajuste host/porta/usuário/banco
pg_dump --format=custom --no-owner \
  --file=macchina_pre_migracao.dump \
  --host=HOST --port=PORTA --username=USUARIO BANCO
```
Guarde o dump fora do servidor da aplicação e registre data/hora e checksum.

### 4.2 Aplicar migrations
Dentro de `backend/`, com `DATABASE_URL` da role de migrations:
```bash
alembic upgrade head
alembic current     # deve mostrar: 0006 (head)
```
Sequência: `0001_cria_tabelas` → `0002_identidade` → `0003_operacoes` →
`0004_unicidade_codigo_barras` → `0005_tentativas_login` →
`0006_troca_senha_obrigatoria`.

### 4.3 Rollback / recuperação
- **Não** use `alembic downgrade` destrutivo em produção: as reversões podem apagar
  movimentações, orçamentos, compatibilidades e históricos.
- Para falha após a migração: restaurar o dump íntegro (passo 4.1) e reimplantar a
  versão anterior da aplicação.
- Para corrigir schema/dados sem rollback destrutivo: criar uma nova migration
  corretiva (ex.: `0007`) e aplicá-la com `alembic upgrade head`.

### 4.4 Verificação pós-migração (somente leitura)
```sql
SELECT version_num FROM alembic_version;                 -- 0006
SELECT count(*) FROM papeis;                              -- 2
SELECT count(*) FROM permissoes;                          -- 17
SELECT count(*) FROM usuarios;                            -- 0 (antes do bootstrap)
SELECT count(*) FROM information_schema.columns
 WHERE table_name='usuarios' AND column_name='deve_trocar_senha';  -- 1
```

## 5. Primeiro administrador

O primeiro administrador é criado **somente por CLI local**, nunca por rota pública:
```bash
cd backend
python -m app.cli criar-admin --login <login>
```
- A senha é pedida duas vezes, não é exibida e não é recebida como argumento.
- Regras de senha: mínimo 8 caracteres, com letras, números e caractere especial.
- O admin criado por CLI **não** entra com `deve_trocar_senha`; a troca obrigatória
  vale para usuários criados pela API de usuários (tela Usuários).
- Recuperação de acesso administrativo: `python -m app.cli recuperar-admin --login <login>`
  (define nova senha, reativa o usuário e revoga sessões). Não há recuperação pública.

## 6. Execução da aplicação

```bash
cd backend
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```
- Em produção, coloque atrás de um reverse proxy com TLS; escute em loopback
  (`127.0.0.1`) e deixe o proxy expor o 443.
- Se o proxy encaminhar `X-Forwarded-For`/`X-Forwarded-Proto`, suba o uvicorn com
  `--proxy-headers --forwarded-allow-ips=<ip-do-proxy>` e confie apenas no IP do proxy.
  Sem essa configuração, a aplicação não deve confiar nesses cabeçalhos.
- Workers: um ou mais processos uvicorn são suportados (o bloqueio de tentativas de
  login é compartilhado pelo PostgreSQL). Ajuste pelo número de conexões do banco.

## 7. Health checks

- **Liveness:** `GET /api/health` → `{"status":"online"}`.
  **Não verifica o banco** — serve apenas para saber se o processo responde.
- Ainda **não existe** endpoint de readiness que teste o banco. Para monitorar de
  verdade, use uma verificação externa que faça um `SELECT 1` no PostgreSQL, ou
  implemente um `/api/ready` dedicado (trabalho futuro).
- Monitore também: taxa de `401`/`429` no login, erros `5xx` e latência da API.

## 8. HTTPS, HSTS e headers

- TLS é terminado no reverse proxy (ex.: Nginx/Caddy/Cloudflare). Use certificado
  válido para o domínio escolhido.
- A aplicação já envia: `Content-Security-Policy`, `X-Content-Type-Options`,
  `X-Frame-Options`, `Referrer-Policy` e `Permissions-Policy` (`backend/app/main.py`).
  O CSP é restritivo (`default-src 'self'`, sem inline de scripts).
- **HSTS (`Strict-Transport-Security`) ainda não está habilitado.** Habilite no proxy
  **somente depois** de HTTPS real funcionando e estável, começando com `max-age`
  curto e `includeSubDomains` só se todos os subdomínios forem HTTPS.
- Garanta redirecionamento HTTP→HTTPS no proxy e cookies/tokens só por HTTPS.

## 9. DNS e Cloudflare (decisão do proprietário)

Antes de qualquer alteração de DNS:
- Definir o destino real (IP/AAA do servidor ou host do PaaS).
- Criar o registro A/AAAA (ou CNAME) para `leandrodev7.dpdns.org`.
- No Cloudflare, se usado: modo SSL **Full (strict)**, proxy conforme decisão,
  e origem aceitando apenas TLS do Cloudflare (ou IPs do Cloudflare).
- **Não altere DNS, proxy ou certificados sem autorização explícita do proprietário.**

## 10. Smoke test pós-publicação

Executar de fora da rede local (cliente externo) e registrar data/hora e resultado:
1. `GET https://<dominio>/api/health` → `{"status":"online"}`.
2. `GET https://<dominio>/app/` → página de login carrega com CSP/headers corretos.
3. Login do administrador → recebe token; `GET /api/auth/me` retorna dados corretos.
4. Operador válido → confirmar que ações sem permissão retornam `403`
   (ex.: `GET /api/usuarios/`, `DELETE /api/produtos/<id>`,
   `GET /api/estoque/produto/<id>/conferencia`).
5. Fluxo de troca de senha obrigatória com um usuário criado pela API.
6. CRUD mínimo de produto + movimentação de estoque + orçamento em rascunho.
7. Verificar logs de erro e que nenhuma senha/token aparece em log.

## 11. Limites e comportamentos conhecidos

- Token expira em 30 minutos; não há refresh automático — novo login após expirar.
- Login: no máximo 5 tentativas por chave `login+origem` em 15 minutos (`429`).
- `GET /api/health` é liveness sem teste de banco.
- A limpeza física de hashes de tentativas é oportunista (não há job de expurgo).
- RLS/multi-tenancy não implementado (modelo de loja única).

## 12. Pendências que exigem decisão do proprietário

- Hospedagem, banco de produção e credenciais.
- Domínio/DNS/Cloudflare e autorização para publicar.
- Habilitar HSTS após HTTPS estável.
- Política de retenção/LGPD.
- Revisar privilégio da role `macchina_teste` (superusuário no ambiente local).
- Avaliar a tela de histórico de compatibilidade (proposta).
