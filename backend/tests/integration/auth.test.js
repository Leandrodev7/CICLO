import test, { after, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { iniciarServidor } from "../helpers/app.js";
import { criarHttp } from "../helpers/http.js";
import { limparBanco, contar } from "../helpers/db.js";
import {
  criarAdminDireto,
  criarClienteDireto,
  inserirToken,
  SENHA_PADRAO,
} from "../helpers/fixtures.js";
import { consultar } from "../helpers/db.js";
import { totp } from "../../src/shared/security.js";
import { chaveLoginGlobal } from "../../src/shared/ratelimit.js";

let servidor;
let http;

before(async () => {
  servidor = await iniciarServidor();
  http = criarHttp(servidor.base);
});

beforeEach(async () => {
  await limparBanco();
  http.limparSessao();
});

after(async () => {
  await servidor.fechar();
});

test("cadastro cria cliente, sessao e cookie seguro", async () => {
  const resposta = await http.post("/api/auth/registrar", {
    email: "Novo.Cliente@Ciclo.local",
    senha: SENHA_PADRAO,
    nome_completo: "Novo Cliente",
  });

  assert.equal(resposta.status, 201);
  assert.equal(resposta.corpo.usuario.email, "novo.cliente@ciclo.local");
  assert.equal(resposta.corpo.usuario.papel, "cliente");
  assert.equal(resposta.corpo.usuario.senha_hash, undefined);

  const cookies = resposta.headers.getSetCookie();
  const sessao = cookies.find((c) => c.startsWith("ciclo_sid="));
  const csrf = cookies.find((c) => c.startsWith("ciclo_csrf="));
  assert.match(sessao, /HttpOnly/i);
  assert.match(sessao, /SameSite=Strict/i);
  assert.doesNotMatch(sessao, /Secure/i); // ambiente de teste e HTTP local
  assert.doesNotMatch(csrf, /HttpOnly/i);

  const eu = await http.get("/api/auth/me");
  assert.equal(eu.status, 200);
  assert.equal(eu.corpo.cliente.nome_completo, "Novo Cliente");
});

test("cadastro duplicado e recusado sem criar segunda conta", async () => {
  await http.post("/api/auth/registrar", {
    email: "dup@ciclo.local",
    senha: SENHA_PADRAO,
    nome_completo: "Primeiro",
  });
  http.limparSessao();
  const segundo = await http.post("/api/auth/registrar", {
    email: "dup@ciclo.local",
    senha: SENHA_PADRAO,
    nome_completo: "Segundo",
  });
  assert.equal(segundo.status, 409);
  assert.equal(await contar("usuarios"), 1);
});

test("login com senha errada e mensagem generica; login correto abre sessao", async () => {
  await criarClienteDireto({ email: "login@ciclo.local", senha: SENHA_PADRAO });

  const errado = await http.post("/api/auth/login", {
    email: "login@ciclo.local",
    senha: "SenhaErrada123",
  });
  assert.equal(errado.status, 403);
  assert.equal(errado.corpo.erro.mensagem, "E-mail ou senha incorretos.");

  const inexistente = await http.post("/api/auth/login", {
    email: "nao.existe@ciclo.local",
    senha: "SenhaErrada123",
  });
  assert.equal(inexistente.status, 403);
  assert.equal(inexistente.corpo.erro.mensagem, errado.corpo.erro.mensagem);

  http.limparSessao();
  const correto = await http.post("/api/auth/login", {
    email: "login@ciclo.local",
    senha: SENHA_PADRAO,
  });
  assert.equal(correto.status, 200);
  assert.equal(correto.corpo.mfa_requerido, false);
  const eu = await http.get("/api/auth/me");
  assert.equal(eu.status, 200);
});

test("requisicoes autenticadas exigem token CSRF e origem permitida", async () => {
  await criarClienteDireto({ email: "csrf@ciclo.local", senha: SENHA_PADRAO });
  await http.post("/api/auth/login", { email: "csrf@ciclo.local", senha: SENHA_PADRAO });

  const semToken = await http.patch(
    "/api/clientes/me",
    { telefone: "+55 11 90000-0000" },
    { cabecalhos: { "x-csrf-token": "" } }
  );
  assert.equal(semToken.status, 403);
  assert.equal(semToken.corpo.erro.codigo, "csrf_invalido");

  const origemErrada = await http.patch(
    "/api/clientes/me",
    { telefone: "+55 11 90000-0000" },
    { cabecalhos: { origin: "http://evil.example" } }
  );
  assert.equal(origemErrada.status, 403);
  assert.equal(origemErrada.corpo.erro.codigo, "origem_invalida");

  const valido = await http.patch("/api/clientes/me", { telefone: "+55 11 90000-0000" });
  assert.equal(valido.status, 200);
  assert.equal(valido.corpo.cliente.telefone, "+55 11 90000-0000");
});

test("logout revoga a sessao e impede reutilizacao", async () => {
  await criarClienteDireto({ email: "logout@ciclo.local", senha: SENHA_PADRAO });
  await http.post("/api/auth/login", { email: "logout@ciclo.local", senha: SENHA_PADRAO });
  assert.equal((await http.get("/api/auth/me")).status, 200);

  const saida = await http.post("/api/auth/logout");
  assert.equal(saida.status, 204);
  assert.equal((await http.get("/api/auth/me")).status, 401);
});

test("verificacao de e-mail consome o token uma unica vez", async () => {
  const cliente = await criarClienteDireto({
    email: "verificar@ciclo.local",
    verificado: false,
  });
  const token = "token-verificacao-de-teste-123456";
  await inserirToken(cliente.usuarioId, "verificar_email", token);

  const primeira = await http.post("/api/auth/email/verificar", { token });
  assert.equal(primeira.status, 200);

  const { rows } = await consultar(
    "SELECT email_verificado_em FROM usuarios WHERE id = $1",
    [cliente.usuarioId]
  );
  assert.ok(rows[0].email_verificado_em);

  const segunda = await http.post("/api/auth/email/verificar", { token });
  assert.equal(segunda.status, 422);
});

test("redefinicao de senha invalida sessoes antigas e troca a credencial", async () => {
  const cliente = await criarClienteDireto({ email: "reset@ciclo.local" });
  await http.post("/api/auth/login", { email: "reset@ciclo.local", senha: SENHA_PADRAO });
  assert.equal((await http.get("/api/auth/me")).status, 200);

  const token = "token-redefinicao-de-teste-123456";
  await inserirToken(cliente.usuarioId, "redefinir_senha", token);

  const redefinir = await http.post("/api/auth/senha/redefinir", {
    token,
    senha: "NovaSenhaForte456!",
  });
  assert.equal(redefinir.status, 200);
  assert.equal((await http.get("/api/auth/me")).status, 401);

  http.limparSessao();
  const antiga = await http.post("/api/auth/login", {
    email: "reset@ciclo.local",
    senha: SENHA_PADRAO,
  });
  assert.equal(antiga.status, 403);

  const nova = await http.post("/api/auth/login", {
    email: "reset@ciclo.local",
    senha: "NovaSenhaForte456!",
  });
  assert.equal(nova.status, 200);
});

test("solicitacao de redefinicao nao revela existencia de conta", async () => {
  await criarClienteDireto({ email: "existe@ciclo.local" });
  const existente = await http.post("/api/auth/senha/solicitar", {
    email: "existe@ciclo.local",
  });
  const inexistente = await http.post("/api/auth/senha/solicitar", {
    email: "nao-existe@ciclo.local",
  });
  assert.equal(existente.status, 202);
  assert.equal(inexistente.status, 202);
  assert.deepEqual(existente.corpo, inexistente.corpo);
});

test("admin exige MFA antes de acessar area administrativa", async () => {
  const admin = await criarAdminDireto({ email: "admin@ciclo.local" });

  const login = await http.post("/api/auth/login", {
    email: admin.email,
    senha: admin.senha,
  });
  assert.equal(login.status, 200);
  assert.equal(login.corpo.mfa_requerido, true);

  const antes = await http.get("/api/admin/pagamentos/indicadores");
  assert.equal(antes.status, 403);
  assert.equal(antes.corpo.erro.codigo, "mfa_pendente");

  const errado = await http.post("/api/auth/mfa", { codigo: "000000" });
  assert.equal(errado.status, 403);

  const codigo = totp(admin.segredo);
  const correto = await http.post("/api/auth/mfa", { codigo });
  assert.equal(correto.status, 200);

  const depois = await http.get("/api/admin/pagamentos/indicadores");
  assert.equal(depois.status, 200);
  assert.equal(typeof depois.corpo.mrr_centavos, "number");

  const reuso = await http.post("/api/auth/mfa", { codigo });
  assert.equal(reuso.status, 403);
  assert.equal(reuso.corpo.erro.codigo, "proibido");
});

test("forca bruta e bloqueada apos cinco falhas por conta", async () => {
  await criarClienteDireto({ email: "bruta@ciclo.local", senha: SENHA_PADRAO });

  for (let i = 0; i < 5; i += 1) {
    const resposta = await http.post("/api/auth/login", {
      email: "bruta@ciclo.local",
      senha: "SenhaErrada123",
    });
    assert.equal(resposta.status, 403);
  }

  const bloqueado = await http.post("/api/auth/login", {
    email: "bruta@ciclo.local",
    senha: SENHA_PADRAO,
  });
  assert.equal(bloqueado.status, 403);
  assert.ok(Number(bloqueado.headers.get("retry-after")) > 0);
  assert.match(bloqueado.corpo.erro.mensagem, /Muitas tentativas/);
});

test("teto global suave atrasa login distribuido sem bloquear a conta", async () => {
  await criarClienteDireto({ email: "global@ciclo.local", senha: SENHA_PADRAO });

  // Logins corretos nao alimentam o bloqueio por conta, apenas o contador
  // global. A partir da 11a tentativa na janela, a resposta e atrasada.
  const tempos = [];
  for (let i = 1; i <= 12; i += 1) {
    const inicio = process.hrtime.bigint();
    const resposta = await http.post("/api/auth/login", {
      email: "global@ciclo.local",
      senha: SENHA_PADRAO,
    });
    tempos.push(Number(process.hrtime.bigint() - inicio) / 1e6);

    assert.equal(resposta.status, 200, `tentativa ${i}`);
    assert.equal(resposta.headers.get("retry-after"), null, `tentativa ${i}`);
  }

  // Padroes: 10 tentativas sem atraso; 11a = 200ms; 12a = 400ms.
  assert.ok(tempos[10] >= 150, `11a tentativa rapida demais: ${tempos[10]}ms`);
  assert.ok(tempos[11] >= 300, `12a tentativa rapida demais: ${tempos[11]}ms`);
  assert.ok(
    tempos[10] + tempos[11] >= 450,
    `soma do atraso insuficiente: ${tempos[10] + tempos[11]}ms`
  );

  // O contador global existe, nao guarda o e-mail em claro e nunca bloqueia.
  const { rows } = await consultar(
    "SELECT chave, contador, bloqueado_ate FROM limites_tentativas WHERE chave = $1",
    [chaveLoginGlobal("global@ciclo.local")]
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].contador, 12);
  assert.equal(rows[0].bloqueado_ate, null);
  assert.equal(rows[0].chave.includes("global@ciclo.local"), false);

  // A conta continua autenticando: o teto e apenas um atraso.
  const depois = await http.post("/api/auth/login", {
    email: "global@ciclo.local",
    senha: SENHA_PADRAO,
  });
  assert.equal(depois.status, 200);
});
