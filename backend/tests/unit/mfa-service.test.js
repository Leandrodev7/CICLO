import test from "node:test";
import assert from "node:assert/strict";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL = "postgresql://usuario:senha@127.0.0.1:55432/ciclo_test";
process.env.SESSION_SECRET = "s".repeat(32);
process.env.WEBHOOK_SECRET = "w".repeat(32);
process.env.PAYMENT_PROVIDER = "simulator";

const { concluirMfaNaTransacao } = await import(
  "../../src/modules/authentication/service.js"
);
const { totp } = await import("../../src/shared/security.js");
const { AppError } = await import("../../src/shared/errors.js");
const { chavesMfa } = await import("../../src/shared/mfa-limit.js");

const SEGREDO = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";
const USUARIO = "usuario-1";
const IP = "203.0.113.10";
const EXPIRA = new Date(Date.now() + 60 * 60 * 1000);

function passoAtual() {
  return Math.floor(Date.now() / 30000);
}

function criarEstado(alteracoes = {}) {
  const sessoes = alteracoes.sessoes ?? [
    {
      id: "sessao-1",
      usuario_id: USUARIO,
      revogada_em: null,
      expira_em: EXPIRA,
      mfa_verificado: false,
    },
    {
      id: "sessao-2",
      usuario_id: USUARIO,
      revogada_em: null,
      expira_em: EXPIRA,
      mfa_verificado: false,
    },
  ];

  return {
    usuario:
      alteracoes.usuario === null
        ? null
        : {
            id: USUARIO,
            email: "usuario@ciclo.local",
            papel: "admin",
            mfa_segredo: SEGREDO,
            mfa_habilitado: true,
            mfa_ultimo_passo: null,
            desativado_em: null,
            ...alteracoes.usuario,
          },
    sessoes: new Map(sessoes.map((item) => [item.id, { ...item }])),
    limites: new Map(
      Object.entries(alteracoes.limites ?? {}).map(([chave, linha]) => [
        chave,
        { ...linha },
      ])
    ),
    auditorias: [],
    eventos: [],
    falharAuditoria: alteracoes.falharAuditoria ?? false,
    async query(sql, parametros = []) {
      if (sql.includes("FROM usuarios WHERE id = $1") && sql.includes("FOR UPDATE")) {
        this.eventos.push("lock-usuario");
        const alvo =
          this.usuario && !this.usuario.desativado_em ? this.usuario : null;
        return { rows: alvo ? [{ ...alvo }] : [] };
      }

      if (sql.includes("FROM sessoes WHERE id = $1 FOR UPDATE")) {
        this.eventos.push("lock-sessao");
        const sessao = this.sessoes.get(parametros[0]);
        return { rows: sessao ? [{ ...sessao }] : [] };
      }

      if (sql.includes("INSERT INTO limites_tentativas")) {
        this.eventos.push(`limite-insert:${parametros[0]}`);
        if (!this.limites.has(parametros[0])) {
          this.limites.set(parametros[0], {
            contador: 0,
            janela_inicio: new Date(),
            bloqueado_ate: null,
          });
        }
        return { rowCount: 1 };
      }

      if (sql.includes("FROM limites_tentativas WHERE chave = $1 FOR UPDATE")) {
        this.eventos.push(`limite-lock:${parametros[0]}`);
        const linha = this.limites.get(parametros[0]);
        return { rows: linha ? [{ ...linha }] : [] };
      }

      if (sql.includes("UPDATE limites_tentativas") && sql.includes("GREATEST")) {
        this.eventos.push(`limite-liberar:${parametros[0]}`);
        const linha = this.limites.get(parametros[0]);
        if (linha) linha.contador = Math.max(linha.contador - 1, 0);
        return { rowCount: linha ? 1 : 0 };
      }

      if (sql.includes("UPDATE limites_tentativas")) {
        this.eventos.push(`limite-persistir:${parametros[0]}`);
        const linha = this.limites.get(parametros[0]);
        if (linha) {
          linha.contador = parametros[1];
          linha.janela_inicio = parametros[2];
          linha.bloqueado_ate = parametros[3];
        }
        return { rowCount: linha ? 1 : 0 };
      }

      if (sql.includes("DELETE FROM limites_tentativas")) {
        this.eventos.push(`limite-remover:${parametros[0]}`);
        this.limites.delete(parametros[0]);
        return { rowCount: 1 };
      }

      if (sql.includes("UPDATE usuarios SET mfa_ultimo_passo")) {
        this.eventos.push("consumir-passo");
        const [id, passo] = parametros;
        const alvo = this.usuario;
        const permitido =
          alvo &&
          alvo.id === id &&
          (alvo.mfa_ultimo_passo === null || alvo.mfa_ultimo_passo < passo);
        if (permitido) alvo.mfa_ultimo_passo = passo;
        return { rowCount: permitido ? 1 : 0 };
      }

      if (sql.includes("UPDATE sessoes SET mfa_verificado")) {
        this.eventos.push("ativar-sessao");
        const [id, usuarioId] = parametros;
        const sessao = this.sessoes.get(id);
        const permitido =
          sessao && sessao.usuario_id === usuarioId && !sessao.revogada_em;
        if (permitido) sessao.mfa_verificado = true;
        return { rowCount: permitido ? 1 : 0 };
      }

      if (sql.includes("INSERT INTO auditoria")) {
        this.eventos.push("auditar");
        if (this.falharAuditoria) {
          throw new Error("auditoria indisponivel");
        }
        const [, , acao] = parametros;
        this.auditorias.push({ acao, metadados: JSON.parse(parametros[5]) });
        return { rowCount: 1 };
      }

      throw new Error(`Consulta inesperada: ${sql}`);
    },
  };
}

async function executar(estado, codigo, opcoes = {}) {
  return concluirMfaNaTransacao(estado, {
    usuarioId: USUARIO,
    sessaoId: opcoes.sessaoId ?? "sessao-1",
    codigo: codigo ?? totp(SEGREDO, passoAtual()),
    ip: IP,
  });
}

async function capturarErro(promessa) {
  try {
    await promessa;
  } catch (erro) {
    return erro;
  }
  assert.fail("esperava um erro");
}

test("sucesso consome o passo, ativa apenas a sessao atual e limpa o contador", async () => {
  const estado = criarEstado();
  const atual = passoAtual();

  const resultado = await executar(estado, totp(SEGREDO, atual));

  assert.equal(resultado.ok, true);
  assert.equal(estado.usuario.mfa_ultimo_passo >= atual, true);
  assert.equal(estado.sessoes.get("sessao-1").mfa_verificado, true);
  assert.equal(estado.sessoes.get("sessao-2").mfa_verificado, false);
  assert.equal(estado.limites.has(chavesMfa(USUARIO, IP).usuario), false);
  assert.equal(estado.limites.get(chavesMfa(USUARIO, IP).ip).contador, 0);
  assert.deepEqual(
    estado.auditorias.map((item) => item.acao),
    ["auth.mfa.concluido"]
  );
  assert.equal(JSON.stringify(estado.auditorias).includes(SEGREDO), false);
  assert.equal(estado.eventos[0], "lock-usuario");
  assert.equal(estado.eventos[1], "lock-sessao");
  assert.ok(
    estado.eventos.indexOf("consumir-passo") < estado.eventos.indexOf("ativar-sessao")
  );
});

test("codigo invalido mantem a reserva, nao consome o passo nem ativa a sessao", async () => {
  const estado = criarEstado();

  const resultado = await executar(estado, "12345");

  assert.deepEqual(resultado, { ok: false, motivo: "codigo_invalido" });
  assert.equal(estado.usuario.mfa_ultimo_passo, null);
  assert.equal(estado.sessoes.get("sessao-1").mfa_verificado, false);
  assert.equal(estado.limites.get(chavesMfa(USUARIO, IP).usuario).contador, 1);
  assert.equal(estado.auditorias.length, 0);
});

test("passo ja utilizado e recusado mesmo com codigo criptograficamente valido", async () => {
  const atual = passoAtual();
  const estado = criarEstado({ usuario: { mfa_ultimo_passo: atual + 2 } });

  const resultado = await executar(estado, totp(SEGREDO, atual));

  assert.deepEqual(resultado, { ok: false, motivo: "codigo_reutilizado" });
  assert.equal(estado.sessoes.get("sessao-1").mfa_verificado, false);
});

test("sessao revogada nao consome tentativa e retorna erro distinto", async () => {
  const estado = criarEstado({
    sessoes: [
      {
        id: "sessao-1",
        usuario_id: USUARIO,
        revogada_em: new Date(),
        expira_em: EXPIRA,
      },
    ],
  });

  const erro = await capturarErro(executar(estado));

  assert.ok(erro instanceof AppError);
  assert.equal(erro.status, 403);
  assert.equal(erro.codigo, "sessao_invalida");
  assert.equal(estado.limites.size, 0);
  assert.equal(estado.usuario.mfa_ultimo_passo, null);
});

test("sessao de outro usuario nao consome tentativa", async () => {
  const estado = criarEstado({
    sessoes: [
      {
        id: "sessao-1",
        usuario_id: "outro-usuario",
        revogada_em: null,
        expira_em: EXPIRA,
      },
    ],
  });

  const erro = await capturarErro(executar(estado));

  assert.equal(erro.codigo, "sessao_invalida");
  assert.equal(estado.limites.size, 0);
});

test("limite estourado devolve bloqueio sem ativar sessao", async () => {
  const chaves = chavesMfa(USUARIO, IP);
  const estado = criarEstado({
    limites: {
      [chaves.usuario]: {
        contador: 5,
        janela_inicio: new Date(),
        bloqueado_ate: null,
      },
    },
  });

  const resultado = await executar(estado);

  assert.equal(resultado.ok, false);
  assert.equal(resultado.motivo, "bloqueado");
  assert.equal(resultado.bloqueioIniciado, true);
  assert.ok(resultado.restante > 0);
  assert.equal(estado.sessoes.get("sessao-1").mfa_verificado, false);
  assert.equal(estado.usuario.mfa_ultimo_passo, null);
  assert.equal(estado.limites.get(chaves.usuario).contador, 6);
  assert.ok(estado.limites.get(chaves.usuario).bloqueado_ate);
  assert.equal(estado.limites.has(chaves.ip), false);
});

test("sucesso preserva as falhas anteriores acumuladas por IP", async () => {
  const chaves = chavesMfa(USUARIO, IP);
  const estado = criarEstado({
    limites: {
      [chaves.ip]: {
        contador: 3,
        janela_inicio: new Date(),
        bloqueado_ate: null,
      },
    },
  });

  const resultado = await executar(estado);

  assert.equal(resultado.ok, true);
  assert.equal(estado.limites.has(chaves.usuario), false);
  assert.equal(estado.limites.get(chaves.ip).contador, 3);
});

test("falha de auditoria impede a conclusao do sucesso", async () => {
  const estado = criarEstado({ falharAuditoria: true });

  const erro = await capturarErro(executar(estado));

  assert.match(erro.message, /auditoria indisponivel/);
  assert.equal(estado.auditorias.length, 0);
});

