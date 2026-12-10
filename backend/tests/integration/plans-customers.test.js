import test, { after, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { iniciarServidor } from "../helpers/app.js";
import { criarHttp } from "../helpers/http.js";
import { limparBanco, consultar } from "../helpers/db.js";
import {
  criarAdminDireto,
  criarClienteDireto,
  criarPlanoDireto,
} from "../helpers/fixtures.js";
import { loginAdmin, loginCliente } from "../helpers/sessao.js";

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

test("admin cria, edita e desativa planos", async () => {
  const admin = await criarAdminDireto({ email: "admin@ciclo.local" });
  await loginAdmin(http, admin);

  const criado = await http.post("/api/admin/planos", {
    nome: "Essencial",
    descricao: "Plano de entrada",
    preco_centavos: 4900,
    periodicidade: "mensal",
  });
  assert.equal(criado.status, 201);
  assert.equal(criado.corpo.plano.preco_centavos, 4900);

  const editado = await http.patch(`/api/admin/planos/${criado.corpo.plano.id}`, {
    preco_centavos: 5900,
    descricao: "Plano de entrada atualizado",
  });
  assert.equal(editado.status, 200);
  assert.equal(editado.corpo.plano.preco_centavos, 5900);
  assert.equal(editado.corpo.plano.nome, "Essencial");

  const desativado = await http.patch(`/api/admin/planos/${criado.corpo.plano.id}`, {
    ativo: false,
  });
  assert.equal(desativado.status, 200);
  assert.equal(desativado.corpo.plano.ativo, false);
});

test("validacao e unicidade de planos sao protegidas", async () => {
  const admin = await criarAdminDireto({ email: "admin@ciclo.local" });
  await loginAdmin(http, admin);

  const precoZero = await http.post("/api/admin/planos", {
    nome: "Zero",
    preco_centavos: 0,
    periodicidade: "mensal",
  });
  assert.equal(precoZero.status, 422);
  assert.equal(precoZero.corpo.erro.codigo, "validacao");

  const periodoSemanal = await http.post("/api/admin/planos", {
    nome: "Semanal",
    preco_centavos: 1000,
    periodicidade: "semanal",
  });
  assert.equal(periodoSemanal.status, 422);

  await http.post("/api/admin/planos", {
    nome: "Unico",
    preco_centavos: 1000,
    periodicidade: "mensal",
  });
  const duplicado = await http.post("/api/admin/planos", {
    nome: "unico",
    preco_centavos: 2000,
    periodicidade: "anual",
  });
  assert.equal(duplicado.status, 409);
});

test("cliente ve apenas planos ativos; admin ve todos", async () => {
  const admin = await criarAdminDireto({ email: "admin@ciclo.local" });
  await criarPlanoDireto({ nome: "Ativo", precoCentavos: 1000, ativo: true });
  await criarPlanoDireto({ nome: "Inativo", precoCentavos: 2000, ativo: false });

  await loginAdmin(http, admin);
  const comoAdmin = await http.get("/api/planos");
  assert.equal(comoAdmin.status, 200);
  assert.equal(comoAdmin.corpo.planos.length, 2);

  const cliente = await criarClienteDireto({ email: "cliente@ciclo.local" });
  http.limparSessao();
  await loginCliente(http, cliente);
  const comoCliente = await http.get("/api/planos");
  assert.equal(comoCliente.status, 200);
  assert.deepEqual(comoCliente.corpo.planos.map((p) => p.nome), ["Ativo"]);
});

test("alterar preco do plano nao altera assinatura ja contratada", async () => {
  const admin = await criarAdminDireto({ email: "admin@ciclo.local" });
  const plano = await criarPlanoDireto({
    nome: "Profissional",
    precoCentavos: 14900,
  });
  const cliente = await criarClienteDireto({ email: "snapshot@ciclo.local" });

  http.limparSessao();
  await loginCliente(http, cliente);
  const contrato = await http.post("/api/assinaturas", { plano_id: plano.id });
  assert.equal(contrato.status, 201);
  assert.equal(contrato.corpo.assinatura.preco_centavos, 14900);

  http.limparSessao();
  await loginAdmin(http, admin);
  const atualizado = await http.patch(`/api/admin/planos/${plano.id}`, {
    preco_centavos: 29900,
  });
  assert.equal(atualizado.status, 200);

  const { rows } = await consultar(
    "SELECT preco_centavos, plano_nome FROM assinaturas WHERE id = $1",
    [contrato.corpo.assinatura.id]
  );
  assert.equal(rows[0].preco_centavos, 14900);
  assert.equal(rows[0].plano_nome, "Profissional");
});

test("rotas administrativas negam acesso a cliente", async () => {
  const cliente = await criarClienteDireto({ email: "intruso@ciclo.local" });
  await loginCliente(http, cliente);

  assert.equal((await http.get("/api/admin/clientes")).status, 403);
  assert.equal(
    (await http.post("/api/admin/planos", {
      nome: "Invasao",
      preco_centavos: 100,
      periodicidade: "mensal",
    })).status,
    403
  );
  assert.equal((await http.get("/api/admin/auditoria")).status, 403);
  assert.equal((await http.get("/api/admin/eventos")).status, 403);
});

test("admin lista clientes e consulta ficha individual", async () => {
  const admin = await criarAdminDireto({ email: "admin@ciclo.local" });
  const cliente = await criarClienteDireto({
    email: "ficha@ciclo.local",
    nome: "Ficha Teste",
  });
  await loginAdmin(http, admin);

  const lista = await http.get("/api/admin/clientes");
  assert.equal(lista.status, 200);
  assert.equal(lista.corpo.clientes.length, 1);
  assert.equal(lista.corpo.clientes[0].email, "ficha@ciclo.local");

  const ficha = await http.get(`/api/admin/clientes/${cliente.clienteId}`);
  assert.equal(ficha.status, 200);
  assert.equal(ficha.corpo.cliente.nome_completo, "Ficha Teste");
  assert.ok(Array.isArray(ficha.corpo.cliente.assinaturas));

  const inexistente = await http.get(
    "/api/admin/clientes/3f6f0f7e-3a2b-4c1d-8e9f-0123456789ab"
  );
  assert.equal(inexistente.status, 404);
});
