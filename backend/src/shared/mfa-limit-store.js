import { chavesMfa, obterLimitesMfa, planejarTentativa } from "./mfa-limit.js";

// Toda a reserva roda no client da transacao aberta pelo chamador. Assim o
// SELECT ... FOR UPDATE, o incremento e a verificacao do TOTP formam uma
// unica unidade atomica, sem brecha para rajadas concorrentes.
async function garantirLinha(client, chave) {
  await client.query(
    `INSERT INTO limites_tentativas (chave, contador, janela_inicio)
     VALUES ($1, 0, now())
     ON CONFLICT (chave) DO NOTHING`,
    [chave]
  );

  const { rows } = await client.query(
    `SELECT contador, janela_inicio, bloqueado_ate
     FROM limites_tentativas WHERE chave = $1 FOR UPDATE`,
    [chave]
  );
  return rows[0];
}

async function persistir(client, chave, estado) {
  await client.query(
    `UPDATE limites_tentativas
     SET contador = $2, janela_inicio = $3, bloqueado_ate = $4, atualizado_em = now()
     WHERE chave = $1`,
    [chave, estado.contador, estado.janela_inicio, estado.bloqueado_ate]
  );
}

export async function reservarTentativaMfa(client, usuarioId, ip) {
  const chaves = chavesMfa(usuarioId, ip);
  const limites = obterLimitesMfa();
  const agora = Date.now();

  // Ordem fixa: usuario -> IP. A mesma ordem e seguida em toda a aplicacao,
  // evitando ciclos de espera entre transacoes concorrentes.
  const estadoUsuario = await garantirLinha(client, chaves.usuario);
  const planoUsuario = planejarTentativa(estadoUsuario, agora, {
    limite: limites.porUsuario,
    janelaMs: limites.janelaMs,
    bloqueioMs: limites.bloqueioMs,
  });

  if (!planoUsuario.permitido) {
    await persistir(client, chaves.usuario, planoUsuario);
    return {
      permitido: false,
      bloqueioIniciado: planoUsuario.iniciouBloqueio,
      restante: planoUsuario.restante,
    };
  }

  const estadoIp = await garantirLinha(client, chaves.ip);
  const planoIp = planejarTentativa(estadoIp, agora, {
    limite: limites.porIp,
    janelaMs: limites.janelaMs,
    bloqueioMs: limites.bloqueioMs,
  });

  if (!planoIp.permitido) {
    await persistir(client, chaves.ip, planoIp);
    return {
      permitido: false,
      bloqueioIniciado: planoIp.iniciouBloqueio,
      restante: planoIp.restante,
    };
  }

  await persistir(client, chaves.usuario, planoUsuario);
  await persistir(client, chaves.ip, planoIp);

  return { permitido: true, bloqueioIniciado: false, restante: 0 };
}

// Reverte a reserva da tentativa bem-sucedida: remove o contador do usuario e
// devolve ao IP apenas a propria contribuicao. Falhas anteriores continuam
// contabilizadas por IP, como na implementacao anterior.
export async function liberarTentativaMfa(client, usuarioId, ip) {
  const chaves = chavesMfa(usuarioId, ip);

  await client.query("DELETE FROM limites_tentativas WHERE chave = $1", [chaves.usuario]);
  await client.query(
    `UPDATE limites_tentativas
     SET contador = GREATEST(contador - 1, 0), atualizado_em = now()
     WHERE chave = $1`,
    [chaves.ip]
  );
}
