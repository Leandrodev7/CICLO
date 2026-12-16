import test from "node:test";
import assert from "node:assert/strict";

const origem = "http://127.0.0.1:8791";

function corpoJson(resposta) {
  return resposta.headers.get("set-cookie");
}

async function hmacHex(segredo, valor) {
  const chave = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(segredo),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const digest = new Uint8Array(await crypto.subtle.sign("HMAC", chave, new TextEncoder().encode(valor)));
  return Array.from(digest).map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

test("health e persistencia D1", async () => {
  const resposta = await fetch(`${origem}/api/health`);
  assert.equal(resposta.status, 200);
  assert.deepEqual(await resposta.json(), { status: "ok", banco: "ok" });
});

test("login, sessao, cookies, CSRF e logout", async () => {
  const login = await fetch(`${origem}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: "admin@workers.local", senha: "SenhaTeste!123" }),
  });
  assert.equal(login.status, 200);
  const loginCorpo = await login.json();
  const cookie = corpoJson(login);
  assert.match(cookie, /ciclo_sessao=/);
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Strict/i);

  const me = await fetch(`${origem}/api/auth/me`, { headers: { Cookie: cookie.split(";")[0] } });
  assert.equal(me.status, 200);
  assert.equal((await me.json()).usuario.papel, "admin");

  const invalido = await fetch(`${origem}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: "admin@workers.local", senha: "senha-invalida" }),
  });
  assert.equal(invalido.status, 401);

  const semCsrf = await fetch(`${origem}/api/admin/planos`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: cookie.split(";")[0],
    },
    body: JSON.stringify({ nome: "Plano Sem CSRF", preco_centavos: 1000, periodicidade: "mensal" }),
  });
  assert.equal(semCsrf.status, 403);

  const comCsrf = await fetch(`${origem}/api/admin/planos`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: cookie.split(";")[0],
      "X-CSRF-Token": loginCorpo.csrf_token,
      "Idempotency-Key": "plano-idempotente-1",
    },
    body: JSON.stringify({ nome: "Plano Worker", preco_centavos: 9900, periodicidade: "mensal" }),
  });
  assert.equal(comCsrf.status, 201);
  const comCsrfRepetido = await fetch(`${origem}/api/admin/planos`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: cookie.split(";")[0],
      "X-CSRF-Token": loginCorpo.csrf_token,
      "Idempotency-Key": "plano-idempotente-1",
    },
    body: JSON.stringify({ nome: "Plano Worker", preco_centavos: 9900, periodicidade: "mensal" }),
  });
  assert.equal(comCsrfRepetido.status, 201);

  const logout = await fetch(`${origem}/api/auth/logout`, {
    method: "POST",
    headers: {
      Cookie: cookie.split(";")[0],
      "X-CSRF-Token": loginCorpo.csrf_token,
    },
  });
  assert.equal(logout.status, 204);
  const meDepoisLogout = await fetch(`${origem}/api/auth/me`, { headers: { Cookie: cookie.split(";")[0] } });
  assert.equal(meDepoisLogout.status, 401);
});

test("cliente, assinatura unica e autorizacao", async () => {
  const login = await fetch(`${origem}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: "cliente@workers.local", senha: "SenhaTeste!123" }),
  });
  assert.equal(login.status, 200);
  const loginCorpo = await login.json();
  const cookie = corpoJson(login).split(";")[0];

  const planos = await fetch(`${origem}/api/planos`, { headers: { Cookie: cookie } });
  assert.equal(planos.status, 200);
  const lista = await planos.json();
  assert.equal(lista.planos.length >= 1, true);

  const primeira = await fetch(`${origem}/api/assinaturas`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: cookie,
      "X-CSRF-Token": loginCorpo.csrf_token,
      "Idempotency-Key": "assinatura-idempotente-1",
    },
    body: JSON.stringify({ plano_id: lista.planos[0].id }),
  });
  assert.equal(primeira.status, 201);

  const repetida = await fetch(`${origem}/api/assinaturas`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: cookie,
      "X-CSRF-Token": loginCorpo.csrf_token,
      "Idempotency-Key": "assinatura-idempotente-1",
    },
    body: JSON.stringify({ plano_id: lista.planos[0].id }),
  });
  assert.equal(repetida.status, 201);

  const segunda = await fetch(`${origem}/api/assinaturas`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: cookie,
      "X-CSRF-Token": loginCorpo.csrf_token,
    },
    body: JSON.stringify({ plano_id: lista.planos[0].id }),
  });
  assert.equal(segunda.status, 409);

  const proibido = await fetch(`${origem}/api/admin/planos`, { headers: { Cookie: cookie } });
  assert.equal(proibido.status, 403);
});

test("administrador exige MFA com TOTP valido", async () => {
  const semCodigo = await fetch(`${origem}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: "mfa@workers.local", senha: "SenhaTeste!123" }),
  });
  assert.equal(semCodigo.status, 200);
  const loginSemCodigo = await semCodigo.json();
  assert.equal(loginSemCodigo.mfa_requerido, true);
  const cookie = semCodigo.headers.get("set-cookie").split(";")[0];

  const alfabeto = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = 0;
  let valor = 0;
  const chaveBytes = [];
  for (const caractere of "JBSWY3DPEHPK3PXP") {
    valor = (valor << 5) | alfabeto.indexOf(caractere);
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      chaveBytes.push((valor >>> bits) & 0xff);
    }
  }
  const dados = new Uint8Array(8);
  new DataView(dados.buffer).setBigUint64(0, BigInt(Math.floor(Date.now() / 30000)));
  const chave = await crypto.subtle.importKey("raw", Uint8Array.from(chaveBytes), { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
  const digest = new Uint8Array(await crypto.subtle.sign("HMAC", chave, dados));
  const offset = digest[digest.length - 1] & 0x0f;
  const codigo = (
    ((digest[offset] & 0x7f) << 24) |
    (digest[offset + 1] << 16) |
    (digest[offset + 2] << 8) |
    digest[offset + 3]
  ) % 1_000_000;

  const valido = await fetch(`${origem}/api/auth/mfa`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: cookie,
      "X-CSRF-Token": loginSemCodigo.csrf_token,
    },
    body: JSON.stringify({ codigo: String(codigo).padStart(6, "0") }),
  });
  assert.equal(valido.status, 200);

  const reutilizado = await fetch(`${origem}/api/auth/mfa`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: cookie,
      "X-CSRF-Token": loginSemCodigo.csrf_token,
    },
    body: JSON.stringify({ codigo: String(codigo).padStart(6, "0") }),
  });
  assert.equal(reutilizado.status, 403);

  const loginBloqueado = await fetch(`${origem}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: "mfa@workers.local", senha: "SenhaTeste!123" }),
  });
  const loginBloqueadoCorpo = await loginBloqueado.json();
  const cookieBloqueado = loginBloqueado.headers.get("set-cookie").split(";")[0];
  for (let tentativa = 0; tentativa < 5; tentativa += 1) {
    const invalido = await fetch(`${origem}/api/auth/mfa`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: cookieBloqueado,
        "X-CSRF-Token": loginBloqueadoCorpo.csrf_token,
      },
      body: JSON.stringify({ codigo: "000000" }),
    });
    if (tentativa === 4) assert.equal(invalido.status, 429);
  }
});

test("registro, verificacao de e-mail e redefinicao de senha", async () => {
  const registro = await fetch(`${origem}/api/auth/registrar`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: "novo.worker@ciclo.local",
      senha: "SenhaNova!123",
      nome_completo: "Novo Cliente Worker",
      telefone: "11999999999",
    }),
  });
  assert.equal(registro.status, 201);
  const registroCorpo = await registro.json();
  assert.equal(registroCorpo.email_verificacao_pendente, true);

  const verificacao = await fetch(`${origem}/api/auth/email/verificar`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token: "verify-worker-token-1234567890" }),
  });
  assert.equal(verificacao.status, 200);

  const redefinir = await fetch(`${origem}/api/auth/senha/redefinir`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token: "reset-worker-token-1234567890", senha: "SenhaReset!123" }),
  });
  assert.equal(redefinir.status, 200);

  const loginNovoReset = await fetch(`${origem}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: "reset@workers.local", senha: "SenhaReset!123" }),
  });
  assert.equal(loginNovoReset.status, 200);
});

test("perfil, plano atualizado e assinaturas cancelaveis", async () => {
  const login = await fetch(`${origem}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: "cliente@workers.local", senha: "SenhaTeste!123" }),
  });
  const loginCorpo = await login.json();
  const cookie = login.headers.get("set-cookie").split(";")[0];

  const perfil = await fetch(`${origem}/api/clientes/me`, { headers: { Cookie: cookie } });
  assert.equal(perfil.status, 200);

  const atualizado = await fetch(`${origem}/api/clientes/me`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Cookie: cookie,
      "X-CSRF-Token": loginCorpo.csrf_token,
    },
    body: JSON.stringify({ nome_completo: "Cliente Worker Atualizado", telefone: "11900000000" }),
  });
  assert.equal(atualizado.status, 200);
  assert.equal((await atualizado.json()).cliente.nome_completo, "Cliente Worker Atualizado");

  const loginAdmin = await fetch(`${origem}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: "admin@workers.local", senha: "SenhaTeste!123" }),
  });
  const adminCorpo = await loginAdmin.json();
  const adminCookie = loginAdmin.headers.get("set-cookie").split(";")[0];
  const planos = await fetch(`${origem}/api/admin/planos`, { headers: { Cookie: adminCookie } });
  const lista = await planos.json();
  assert.equal(lista.planos.length >= 1, true);
  const plano = lista.planos[0];
  const planoAtualizado = await fetch(`${origem}/api/admin/planos/${plano.id}`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Cookie: adminCookie,
      "X-CSRF-Token": adminCorpo.csrf_token,
    },
    body: JSON.stringify({ descricao: "Descricao atualizada pelo Worker" }),
  });
  assert.equal(planoAtualizado.status, 200);

  const assinaturaAtual = await fetch(`${origem}/api/assinaturas/atual`, { headers: { Cookie: cookie } });
  assert.equal(assinaturaAtual.status, 200);
  const cancelamento = await fetch(`${origem}/api/assinaturas/atual/cancelar`, {
    method: "POST",
    headers: { Cookie: cookie, "X-CSRF-Token": loginCorpo.csrf_token },
  });
  assert.equal([200, 404].includes(cancelamento.status), true);
});

test("checkout simulado, pagamento confirmado e idempotencia", async () => {
  const login = await fetch(`${origem}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: "cliente@workers.local", senha: "SenhaTeste!123" }),
  });
  const loginCorpo = await login.json();
  const cookie = login.headers.get("set-cookie").split(";")[0];
  const planos = await fetch(`${origem}/api/planos`, { headers: { Cookie: cookie } });
  const plano = (await planos.json()).planos[0];
  const contrato = await fetch(`${origem}/api/assinaturas`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: cookie,
      "X-CSRF-Token": loginCorpo.csrf_token,
    },
    body: JSON.stringify({ plano_id: plano.id }),
  });
  assert.equal(contrato.status, 201);
  const contratoCorpo = await contrato.json();
  const pagamento = contratoCorpo.pagamento;
  const token = contratoCorpo.checkout.url.split("token=")[1];

  const resumo = await fetch(`${origem}/api/checkout/${encodeURIComponent(token)}`);
  assert.equal(resumo.status, 200);
  assert.equal((await resumo.json()).pagamento.id, pagamento.id);

  const falha = await fetch(`${origem}/api/checkout/${encodeURIComponent(token)}/simular`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ resultado: "falha_comunicacao" }),
  });
  assert.equal(falha.status, 502);

  const concorrentes = await Promise.all([
    fetch(`${origem}/api/checkout/${encodeURIComponent(token)}/simular`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ resultado: "aprovado" }),
    }),
    fetch(`${origem}/api/checkout/${encodeURIComponent(token)}/simular`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ resultado: "aprovado" }),
    }),
  ]);
  assert.equal(concorrentes.filter((resposta) => resposta.status === 202).length, 1);
  assert.equal(concorrentes.filter((resposta) => resposta.status === 404).length, 1);

  const detalhe = await fetch(`${origem}/api/pagamentos/${pagamento.id}`, { headers: { Cookie: cookie } });
  assert.equal(detalhe.status, 200);
  assert.equal((await detalhe.json()).pagamento.situacao, "confirmed");

  const loginAdmin = await fetch(`${origem}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: "admin@workers.local", senha: "SenhaTeste!123" }),
  });
  const adminCorpo = await loginAdmin.json();
  const adminCookie = loginAdmin.headers.get("set-cookie").split(";")[0];
  const estorno = await fetch(`${origem}/api/admin/pagamentos/${pagamento.id}/estornar`, {
    method: "POST",
    headers: { Cookie: adminCookie, "X-CSRF-Token": adminCorpo.csrf_token },
  });
  assert.equal(estorno.status, 202);

  const segundaSimulacao = await fetch(`${origem}/api/checkout/${encodeURIComponent(token)}/simular`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ resultado: "aprovado" }),
  });
  assert.equal(segundaSimulacao.status, 404);
});

test("bloqueio persistido de login e limites de senha", async () => {
  for (let tentativa = 1; tentativa <= 5; tentativa += 1) {
    const resposta = await fetch(`${origem}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "bloqueio@workers.local", senha: "senha-invalida" }),
    });
    if (tentativa === 5) assert.equal(resposta.status, 429);
  }

  for (let tentativa = 1; tentativa <= 11; tentativa += 1) {
    const resposta = await fetch(`${origem}/api/auth/senha/solicitar`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "reset@workers.local" }),
    });
    if (tentativa === 11) assert.equal(resposta.status, 429);
  }

  for (let tentativa = 1; tentativa <= 21; tentativa += 1) {
    const resposta = await fetch(`${origem}/api/auth/email/verificar`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: "token-invalido-verificacao-123456" }),
    });
    if (tentativa === 21) assert.equal(resposta.status, 429);
  }
});

test("webhook, eventos, auditoria e financeiro", async () => {
  const login = await fetch(`${origem}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: "admin@workers.local", senha: "SenhaTeste!123" }),
  });
  const loginCorpo = await login.json();
  const cookie = login.headers.get("set-cookie").split(";")[0];

  const expiradas = await fetch(`${origem}/api/admin/assinaturas?situacao=expired`, { headers: { Cookie: cookie } });
  assert.equal(expiradas.status, 200);
  assert.equal((await expiradas.json()).assinaturas.some((assinatura) => assinatura.id === "s-cron"), true);

  const eventoCorpo = JSON.stringify({
    id: "evt-http-workers",
    type: "payment.pending",
    external_id: "sim_inexistente",
    occurred_at: new Date().toISOString(),
  });
  const invalido = await fetch(`${origem}/api/webhooks/simulator`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Ciclo-Signature": "000000" },
    body: eventoCorpo,
  });
  assert.equal(invalido.status, 401);
  const webhook = await fetch(`${origem}/api/webhooks/simulator`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Ciclo-Signature": await hmacHex(process.env.WORKER_TEST_WEBHOOK_SECRET || "", eventoCorpo),
    },
    body: eventoCorpo,
  });
  assert.equal(webhook.status, 200);
  assert.equal((await webhook.json()).duplicado, false);

  const duplicado = await fetch(`${origem}/api/webhooks/simulator`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Ciclo-Signature": await hmacHex(process.env.WORKER_TEST_WEBHOOK_SECRET || "", eventoCorpo),
    },
    body: eventoCorpo,
  });
  assert.equal(duplicado.status, 200);
  assert.equal((await duplicado.json()).duplicado, true);

  const replayCorpo = JSON.stringify({
    id: "evt-http-replay",
    type: "payment.pending",
    external_id: "sim_inexistente",
    occurred_at: "2000-01-01T00:00:00.000Z",
  });
  const replay = await fetch(`${origem}/api/webhooks/simulator`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Ciclo-Signature": await hmacHex(process.env.WORKER_TEST_WEBHOOK_SECRET || "", replayCorpo),
    },
    body: replayCorpo,
  });
  assert.equal(replay.status, 422);

  const eventos = await fetch(`${origem}/api/admin/eventos`, { headers: { Cookie: cookie } });
  assert.equal(eventos.status, 200);

  const auditoria = await fetch(`${origem}/api/admin/auditoria`, { headers: { Cookie: cookie } });
  assert.equal(auditoria.status, 200);

  const financeiro = await fetch(`${origem}/api/admin/financeiro?periodo=ano&ano=2026`, { headers: { Cookie: cookie } });
  assert.equal(financeiro.status, 200);
  assert.equal("indicadores" in await financeiro.json(), true);

  const indicadores = await fetch(`${origem}/api/admin/pagamentos/indicadores`, { headers: { Cookie: cookie } });
  assert.equal(indicadores.status, 200);
  assert.ok(loginCorpo.csrf_token);
});
