import inspect
import sys
import unittest
from decimal import Decimal
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from fastapi.testclient import TestClient

from app.api.deps import (
    exigir_orcamento_gerenciar,
    exigir_orcamento_ler,
    obter_repositorio_estoque,
    obter_repositorio_identidade,
    obter_repositorio_orcamento,
)
from app.main import app
from app.repositories.estoque_repository import RepositorioEstoqueEmMemoria
from app.repositories.identidade_repository import RepositorioIdentidadeEmMemoria
from app.repositories.orcamento_repository import RepositorioOrcamentoEmMemoria
from app.repositories.produto_repository import RepositorioProdutoEmMemoria
from app.services.autorizacao import (
    PERMISSOES_ADMINISTRADOR,
    PERMISSOES_OPERADOR,
)


client = TestClient(app)

ADMIN = {
    "id": 1,
    "login": "admin",
    "permissoes": set(PERMISSOES_ADMINISTRADOR),
}
OPERADOR = {
    "id": 2,
    "login": "operador",
    "permissoes": set(PERMISSOES_OPERADOR),
}


def _produto(sku, descricao=None):
    return {
        "nome": f"Produto {sku}",
        "sku": sku,
        "codigo_barras": None,
        "descricao": descricao,
        "categoria_id": None,
        "marca_id": None,
        "fabricante_id": None,
    }


def _item(produto_id=1, **alteracoes):
    dados = {
        "produto_id": produto_id,
        "quantidade": 2,
        "preco_unitario": "10.50",
    }
    dados.update(alteracoes)
    return dados


class BaseOrcamentosAPI(unittest.TestCase):

    def setUp(self):
        self.produtos = RepositorioProdutoEmMemoria()
        self.produto = self.produtos.criar(_produto("PECA-001", "Farol"))
        self.outro_produto = self.produtos.criar(_produto("PECA-002"))
        self.produto_inativo = self.produtos.criar(_produto("PECA-003"))
        self.produtos.desativar(
            self.produto_inativo["id"], "teste", ADMIN["id"]
        )
        self.estoque = RepositorioEstoqueEmMemoria(produtos=self.produtos)
        self.repositorio = RepositorioOrcamentoEmMemoria(produtos=self.produtos)
        app.dependency_overrides[obter_repositorio_orcamento] = (
            lambda: self.repositorio
        )
        app.dependency_overrides[obter_repositorio_estoque] = (
            lambda: self.estoque
        )
        app.dependency_overrides[exigir_orcamento_ler] = lambda: ADMIN
        app.dependency_overrides[exigir_orcamento_gerenciar] = lambda: ADMIN

    def tearDown(self):
        app.dependency_overrides.clear()

    def assert_erro(self, resposta, status, loc=None):
        self.assertEqual(resposta.status_code, status)
        detalhes = resposta.json()["detail"]
        self.assertIsInstance(detalhes, list)
        self.assertTrue(detalhes)
        for item in detalhes:
            self.assertEqual(set(item), {"type", "loc", "msg"})
            self.assertNotIn("input", item)
        if loc is not None:
            self.assertEqual(detalhes[0]["loc"], loc)

    def criar(self, **alteracoes):
        dados = {
            "cliente_nome": "Maria Silva",
            "observacoes": "Retirada na loja",
            "status": "rascunho",
            "itens": [_item()],
        }
        dados.update(alteracoes)
        return client.post("/api/orcamentos/", json=dados)

    def atualizar(self, orcamento_id=1, **alteracoes):
        dados = {
            "cliente_nome": "Maria Silva",
            "observacoes": "Retirada na loja",
            "status": None,
            "itens": [_item()],
            "motivo_revisao": None,
        }
        dados.update(alteracoes)
        return client.put(f"/api/orcamentos/{orcamento_id}", json=dados)

    def como_enviado(self, orcamento_id=1):
        self.repositorio._orcamentos[orcamento_id]["status"] = "enviado"

    def patch_status(self, orcamento_id=1, status="enviado", motivo=None):
        corpo = {"status": status}
        if motivo is not None:
            corpo["motivo"] = motivo
        return client.patch(
            f"/api/orcamentos/{orcamento_id}/status", json=corpo
        )

    def enviar(self, orcamento_id=1):
        return self.patch_status(orcamento_id, "enviado")

    def aprovar(self, orcamento_id=1):
        return self.patch_status(orcamento_id, "aprovado")

    def devolver(self, orcamento_id=1, motivo=None):
        return self.patch_status(orcamento_id, "rascunho", motivo)

    def cancelar(self, orcamento_id=1, motivo="cliente desistiu"):
        return client.request(
            "DELETE",
            f"/api/orcamentos/{orcamento_id}",
            json={"motivo": motivo},
        )


class TestOrcamentosAutenticacao(unittest.TestCase):

    def setUp(self):
        self.produtos = RepositorioProdutoEmMemoria()
        self.produtos.criar(_produto("PECA-001"))
        self.repositorio = RepositorioOrcamentoEmMemoria(produtos=self.produtos)
        app.dependency_overrides[obter_repositorio_orcamento] = (
            lambda: self.repositorio
        )
        app.dependency_overrides[obter_repositorio_identidade] = (
            lambda: RepositorioIdentidadeEmMemoria()
        )

    def tearDown(self):
        app.dependency_overrides.clear()

    def test_sem_token_retorna_401(self):
        resposta = client.get("/api/orcamentos/")

        self.assertEqual(resposta.status_code, 401)
        self.assertEqual(resposta.headers["www-authenticate"], "Bearer")

    def test_operador_gerencia_orcamentos(self):
        app.dependency_overrides[exigir_orcamento_ler] = lambda: OPERADOR
        app.dependency_overrides[exigir_orcamento_gerenciar] = lambda: OPERADOR

        resposta = client.post(
            "/api/orcamentos/",
            json={
                "cliente_nome": "Maria Silva",
                "itens": [_item()],
            },
        )

        self.assertEqual(resposta.status_code, 201)

    def test_usuario_sem_permissao_retorna_403(self):
        sem_permissao = {"id": 3, "login": "visitante", "permissoes": set()}
        app.dependency_overrides[exigir_orcamento_ler] = lambda: sem_permissao
        app.dependency_overrides[exigir_orcamento_gerenciar] = (
            lambda: sem_permissao
        )

        listagem = client.get("/api/orcamentos/")
        criacao = client.post(
            "/api/orcamentos/",
            json={"cliente_nome": "Maria Silva", "itens": [_item()]},
        )

        self.assertEqual(listagem.status_code, 403)
        self.assertEqual(criacao.status_code, 403)


class TestCriacaoOrcamentosAPI(BaseOrcamentosAPI):

    def test_criacao_exige_rascunho_e_gera_snapshots(self):
        resposta = self.criar()

        self.assertEqual(resposta.status_code, 201)
        corpo = resposta.json()
        self.assertEqual(corpo["status"], "rascunho")
        self.assertEqual(corpo["versao"], 1)
        self.assertEqual(corpo["usuario_id"], ADMIN["id"])
        self.assertEqual(corpo["itens"][0]["produto_nome"], self.produto["nome"])
        self.assertEqual(corpo["itens"][0]["produto_sku"], "PECA-001")
        self.assertEqual(corpo["itens"][0]["descricao"], "Farol")
        self.assertEqual(
            Decimal(str(corpo["itens"][0]["subtotal"])), Decimal("21.00")
        )
        self.assertEqual(Decimal(str(corpo["total"])), Decimal("21.00"))

    def test_status_diferente_de_rascunho_e_rejeitado(self):
        for status in ("enviado", "aprovado", "cancelado"):
            with self.subTest(status=status):
                resposta = self.criar(status=status)
                self.assert_erro(resposta, 422, ["body", "status"])

    def test_item_com_produto_invalido_retorna_422(self):
        inexistente = self.criar(itens=[_item(produto_id=999)])
        inativo = self.criar(
            itens=[
                _item(),
                _item(produto_id=self.produto_inativo["id"]),
            ]
        )

        self.assert_erro(
            inexistente, 422, ["body", "itens", 0, "produto_id"]
        )
        self.assert_erro(inativo, 422, ["body", "itens", 1, "produto_id"])

    def test_validacao_de_itens_e_cliente(self):
        vazio = self.criar(itens=[])
        quantidade_zero = self.criar(itens=[_item(quantidade=0)])
        preco_negativo = self.criar(itens=[_item(preco_unitario="-1.00")])
        cliente_curto = self.criar(cliente_nome="A")
        extra = self.criar(campo_extra=True)

        for resposta in (
            vazio,
            quantidade_zero,
            preco_negativo,
            cliente_curto,
            extra,
        ):
            self.assert_erro(resposta, 422)

    def test_listagem_filtra_e_ordena_por_mais_recente(self):
        self.criar(cliente_nome="Maria Silva")
        self.criar(cliente_nome="João Souza")
        segundo = self.repositorio._orcamentos[2]
        segundo["status"] = "enviado"

        todos = client.get("/api/orcamentos/")
        por_cliente = client.get(
            "/api/orcamentos/", params={"cliente_nome": "joão"}
        )
        por_status = client.get(
            "/api/orcamentos/", params={"status": "enviado"}
        )

        self.assertEqual(todos.json()["total"], 2)
        self.assertEqual(todos.json()["itens"][0]["id"], 2)
        self.assertEqual(por_cliente.json()["total"], 1)
        self.assertEqual(por_status.json()["total"], 1)

    def test_busca_e_inexistente(self):
        criado = self.criar().json()

        busca = client.get(f"/api/orcamentos/{criado['id']}")
        ausente = client.get("/api/orcamentos/99")

        self.assertEqual(busca.status_code, 200)
        self.assertEqual(busca.json()["cliente_nome"], "Maria Silva")
        self.assert_erro(ausente, 404, ["path", "orcamento_id"])


class TestAtualizacaoOrcamentosAPI(BaseOrcamentosAPI):

    def test_atualizar_rascunho_nao_gera_versao(self):
        self.criar()

        resposta = self.atualizar(
            cliente_nome="Maria Souza",
            itens=[_item(produto_id=self.outro_produto["id"], quantidade=3)],
        )

        self.assertEqual(resposta.status_code, 200)
        corpo = resposta.json()
        self.assertEqual(corpo["cliente_nome"], "Maria Souza")
        self.assertEqual(corpo["versao"], 1)
        self.assertEqual(
            Decimal(str(corpo["total"])), Decimal("31.50")
        )
        versoes = client.get("/api/orcamentos/1/versoes")
        self.assertEqual(versoes.json(), [])

    def test_status_igual_ao_atual_e_aceito(self):
        self.criar()

        resposta = self.atualizar(status="rascunho")

        self.assertEqual(resposta.status_code, 200)
        self.assertEqual(resposta.json()["status"], "rascunho")

    def test_put_nao_altera_status_diretamente(self):
        self.criar()

        resposta = self.atualizar(status="enviado")

        self.assert_erro(resposta, 422, ["body", "status"])
        self.assertEqual(
            client.get("/api/orcamentos/1").json()["status"], "rascunho"
        )

        self.enviar()
        resposta = self.atualizar(status="aprovado")

        self.assert_erro(resposta, 422, ["body", "status"])
        self.assertEqual(
            client.get("/api/orcamentos/1").json()["status"], "enviado"
        )

    def test_editar_enviado_exige_motivo_e_cria_versao(self):
        self.criar()
        self.como_enviado()

        sem_motivo = self.atualizar()
        self.assert_erro(sem_motivo, 422, ["body", "motivo_revisao"])

        resposta = self.atualizar(
            itens=[_item(quantidade=4)],
            motivo_revisao="cliente pediu mais peças",
        )

        self.assertEqual(resposta.status_code, 200)
        self.assertEqual(resposta.json()["versao"], 2)
        self.assertEqual(
            Decimal(str(resposta.json()["total"])), Decimal("42.00")
        )

        versoes = client.get("/api/orcamentos/1/versoes")
        self.assertEqual(versoes.status_code, 200)
        self.assertEqual(len(versoes.json()), 1)
        self.assertEqual(versoes.json()[0]["versao"], 1)
        self.assertEqual(versoes.json()[0]["motivo"], "cliente pediu mais peças")

        detalhe = client.get("/api/orcamentos/1/versoes/1")
        self.assertEqual(detalhe.status_code, 200)
        self.assertEqual(
            Decimal(str(detalhe.json()["conteudo"]["total"])),
            Decimal("21.00"),
        )

        historico = client.get("/api/orcamentos/1/historico")
        acoes = [evento["acao"] for evento in historico.json()]
        self.assertEqual(
            acoes, ["criado", "versao_gerada", "atualizado"]
        )

    def test_orcamento_aprovado_ou_cancelado_e_imutavel(self):
        self.criar()
        for status in ("aprovado", "cancelado"):
            with self.subTest(status=status):
                self.repositorio._orcamentos[1]["status"] = status
                resposta = self.atualizar()
                self.assert_erro(resposta, 409, ["path", "orcamento_id"])

    def test_atualizar_inexistente_retorna_404(self):
        resposta = self.atualizar(orcamento_id=99)

        self.assert_erro(resposta, 404, ["path", "orcamento_id"])

    def test_versao_inexistente_retorna_404(self):
        self.criar()

        self.assert_erro(
            client.get("/api/orcamentos/1/versoes/9"), 404, ["path", "versao"]
        )


class TestCancelamentoOrcamentosAPI(BaseOrcamentosAPI):

    def test_cancelar_mantem_estoque_intacto(self):
        self.criar()

        resposta = client.request(
            "DELETE", "/api/orcamentos/1", json={"motivo": "cliente desistiu"}
        )

        self.assertEqual(resposta.status_code, 204)
        orcamento = client.get("/api/orcamentos/1")
        self.assertEqual(orcamento.json()["status"], "cancelado")
        self.assertEqual(
            self.estoque.obter_saldo(self.produto["id"])["saldo"], 0
        )

        repetido = client.request(
            "DELETE", "/api/orcamentos/1", json={"motivo": "outro motivo"}
        )
        self.assert_erro(repetido, 409, ["path", "orcamento_id"])

        edicao = self.atualizar()
        self.assert_erro(edicao, 409, ["path", "orcamento_id"])

    def test_cancelar_inexistente_retorna_404(self):
        resposta = client.request(
            "DELETE", "/api/orcamentos/99", json={"motivo": "teste"}
        )

        self.assert_erro(resposta, 404, ["path", "orcamento_id"])

    def test_cancelamento_exige_motivo_valido(self):
        self.criar()

        sem_motivo = client.request("DELETE", "/api/orcamentos/1", json={})
        curto = client.request(
            "DELETE", "/api/orcamentos/1", json={"motivo": "ab"}
        )

        self.assert_erro(sem_motivo, 422)
        self.assert_erro(curto, 422)

    def test_historico_e_versoes_de_inexistente_retornam_404(self):
        self.assert_erro(client.get("/api/orcamentos/99/historico"), 404)
        self.assert_erro(client.get("/api/orcamentos/99/versoes"), 404)


class TestMaquinaEstadosOrcamentosAPI(BaseOrcamentosAPI):

    def test_rascunho_pode_ser_enviado(self):
        self.criar()

        resposta = self.enviar()

        self.assertEqual(resposta.status_code, 200)
        corpo = resposta.json()
        self.assertEqual(corpo["status"], "enviado")
        self.assertEqual(corpo["versao"], 1)

        historico = client.get("/api/orcamentos/1/historico").json()
        self.assertEqual(
            [evento["acao"] for evento in historico],
            ["criado", "status_alterado"],
        )
        self.assertEqual(historico[-1]["versao"], 1)
        self.assertEqual(historico[-1]["usuario_id"], ADMIN["id"])
        self.assertTrue(historico[-1]["criado_em"])

    def test_enviado_pode_ser_aprovado(self):
        self.criar()
        self.enviar()

        resposta = self.aprovar()

        self.assertEqual(resposta.status_code, 200)
        self.assertEqual(resposta.json()["status"], "aprovado")
        self.assertEqual(resposta.json()["versao"], 1)

        historico = client.get("/api/orcamentos/1/historico").json()
        self.assertEqual(
            [evento["acao"] for evento in historico],
            ["criado", "status_alterado", "status_alterado"],
        )
        self.assertEqual(historico[-1]["usuario_id"], ADMIN["id"])

    def test_devolucao_exige_justificativa_e_gera_versao(self):
        self.criar()
        self.enviar()

        sem_motivo = self.devolver()
        curta = self.devolver(motivo="ab")

        self.assert_erro(sem_motivo, 422, ["body", "motivo"])
        self.assert_erro(curta, 422, ["body", "motivo"])

        resposta = self.devolver(motivo="cliente pediu ajuste")

        self.assertEqual(resposta.status_code, 200)
        corpo = resposta.json()
        self.assertEqual(corpo["status"], "rascunho")
        self.assertEqual(corpo["versao"], 2)

        versoes = client.get("/api/orcamentos/1/versoes").json()
        self.assertEqual(len(versoes), 1)
        self.assertEqual(versoes[0]["versao"], 1)
        self.assertEqual(versoes[0]["status"], "enviado")
        self.assertEqual(versoes[0]["motivo"], "cliente pediu ajuste")
        self.assertEqual(versoes[0]["usuario_id"], ADMIN["id"])
        self.assertTrue(versoes[0]["criado_em"])

        detalhe = client.get("/api/orcamentos/1/versoes/1").json()
        self.assertEqual(
            Decimal(str(detalhe["conteudo"]["total"])), Decimal("21.00")
        )
        self.assertEqual(len(detalhe["conteudo"]["itens"]), 1)

        historico = client.get("/api/orcamentos/1/historico").json()
        self.assertEqual(
            [evento["acao"] for evento in historico],
            ["criado", "status_alterado", "versao_gerada", "status_alterado"],
        )
        gerada = historico[2]
        self.assertEqual(gerada["versao"], 1)
        self.assertEqual(gerada["observacao"], "cliente pediu ajuste")
        alteracao = historico[3]
        self.assertEqual(alteracao["versao"], 2)
        self.assertEqual(alteracao["usuario_id"], ADMIN["id"])
        self.assertEqual(alteracao["observacao"], "cliente pediu ajuste")
        self.assertTrue(alteracao["criado_em"])

        edicao = self.atualizar(itens=[_item(quantidade=5)])
        self.assertEqual(edicao.status_code, 200)
        self.assertEqual(edicao.json()["versao"], 2)
        self.assertEqual(len(client.get("/api/orcamentos/1/versoes").json()), 1)
        preservada = client.get("/api/orcamentos/1/versoes/1").json()
        self.assertEqual(
            Decimal(str(preservada["conteudo"]["total"])), Decimal("21.00")
        )

    def test_transicoes_proibidas_retornam_409(self):
        self.criar()

        self.assert_erro(self.aprovar(), 409, ["body", "status"])
        self.assert_erro(
            self.patch_status(status="rascunho", motivo="teste"),
            409,
            ["body", "status"],
        )

        self.enviar()
        self.assert_erro(self.enviar(), 409, ["body", "status"])

        self.aprovar()
        for alvo in ("enviado", "rascunho", "aprovado"):
            with self.subTest(alvo=alvo):
                self.assert_erro(
                    self.patch_status(status=alvo, motivo="teste"), 409
                )
        self.assert_erro(self.cancelar(), 409, ["path", "orcamento_id"])

    def test_cancelamento_permitido_de_rascunho_e_enviado(self):
        self.criar()

        self.assertEqual(self.cancelar(1).status_code, 204)
        self.assertEqual(
            client.get("/api/orcamentos/1").json()["status"], "cancelado"
        )

        self.criar()
        self.enviar(2)
        self.assertEqual(self.cancelar(2).status_code, 204)
        self.assertEqual(
            client.get("/api/orcamentos/2").json()["status"], "cancelado"
        )

    def test_aprovado_e_imutavel_em_todas_as_operacoes(self):
        self.criar()
        self.enviar()
        self.aprovar()

        self.assert_erro(self.atualizar(), 409, ["path", "orcamento_id"])
        self.assert_erro(self.cancelar(), 409, ["path", "orcamento_id"])
        for alvo in ("enviado", "rascunho", "aprovado"):
            with self.subTest(alvo=alvo):
                self.assert_erro(
                    self.patch_status(status=alvo, motivo="teste"), 409
                )

        self.assertEqual(
            client.get("/api/orcamentos/1").json()["status"], "aprovado"
        )

    def test_cancelado_e_imutavel_em_todas_as_operacoes(self):
        self.criar()
        self.cancelar()

        self.assert_erro(self.atualizar(), 409, ["path", "orcamento_id"])
        self.assert_erro(self.cancelar(), 409, ["path", "orcamento_id"])
        for alvo in ("enviado", "rascunho", "aprovado"):
            with self.subTest(alvo=alvo):
                self.assert_erro(
                    self.patch_status(status=alvo, motivo="teste"), 409
                )

        self.assertEqual(
            client.get("/api/orcamentos/1").json()["status"], "cancelado"
        )

    def test_produto_inativo_em_item_historico_e_preservado(self):
        self.criar()
        self.produtos.desativar(self.produto["id"], "teste", ADMIN["id"])

        resposta = self.atualizar(
            cliente_nome="Maria Souza",
            itens=[_item(produto_id=self.produto["id"], quantidade=3)],
        )

        self.assertEqual(resposta.status_code, 200)
        corpo = resposta.json()
        item = corpo["itens"][0]
        self.assertEqual(item["produto_id"], self.produto["id"])
        self.assertEqual(item["produto_nome"], self.produto["nome"])
        self.assertEqual(item["produto_sku"], "PECA-001")
        self.assertEqual(item["descricao"], "Farol")
        self.assertEqual(Decimal(str(corpo["total"])), Decimal("31.50"))

        leitura = client.get("/api/orcamentos/1")
        self.assertEqual(leitura.status_code, 200)
        self.assertEqual(leitura.json()["itens"][0]["produto_nome"], "Produto PECA-001")

    def test_edicao_nao_permite_produto_inativo_novo_ou_substituicao(self):
        self.criar(itens=[_item(produto_id=self.outro_produto["id"])])
        self.produtos.desativar(self.produto["id"], "teste", ADMIN["id"])

        novo_item = self.atualizar(
            itens=[
                _item(produto_id=self.outro_produto["id"]),
                _item(produto_id=self.produto["id"]),
            ]
        )
        substituicao = self.atualizar(
            itens=[_item(produto_id=self.produto["id"])]
        )

        self.assert_erro(novo_item, 422, ["body", "itens", 1, "produto_id"])
        self.assert_erro(
            substituicao, 422, ["body", "itens", 0, "produto_id"]
        )

    def test_permissoes_e_usuario_responsavel_na_transicao(self):
        self.criar()
        sem_permissao = {
            "id": 3,
            "login": "visitante",
            "permissoes": set(),
        }
        app.dependency_overrides[exigir_orcamento_gerenciar] = (
            lambda: sem_permissao
        )

        self.assertEqual(self.enviar().status_code, 403)

        app.dependency_overrides[exigir_orcamento_gerenciar] = lambda: OPERADOR
        resposta = self.enviar()

        self.assertEqual(resposta.status_code, 200)
        self.assertEqual(resposta.json()["usuario_id"], ADMIN["id"])
        historico = client.get("/api/orcamentos/1/historico").json()
        self.assertEqual(historico[-1]["usuario_id"], OPERADOR["id"])


class TestParidadeMaquinaEstados(unittest.TestCase):

    def test_repositorios_compartilham_as_regras(self):
        from app.repositories import orcamento_repository as memoria
        from app.repositories import orcamento_sql as sql

        self.assertIs(sql.TRANSICOES_STATUS, memoria.TRANSICOES_STATUS)
        self.assertIs(
            sql.garantir_transicao_permitida,
            memoria.garantir_transicao_permitida,
        )
        self.assertIs(
            sql.selecionar_item_historico,
            memoria.selecionar_item_historico,
        )
        self.assertEqual(
            inspect.signature(
                sql.RepositorioOrcamentoSQL.alterar_status
            ),
            inspect.signature(
                memoria.RepositorioOrcamentoEmMemoria.alterar_status
            ),
        )
        self.assertEqual(
            inspect.signature(sql.RepositorioOrcamentoSQL.cancelar),
            inspect.signature(
                memoria.RepositorioOrcamentoEmMemoria.cancelar
            ),
        )

    def test_matriz_completa_de_transicoes(self):
        from app.repositories.orcamento_repository import (
            OrcamentoImutavelError,
            TransicaoStatusInvalidaError,
            garantir_transicao_permitida,
        )

        permitidas = {
            ("rascunho", "enviado"),
            ("rascunho", "cancelado"),
            ("enviado", "aprovado"),
            ("enviado", "rascunho"),
            ("enviado", "cancelado"),
        }
        estados = ("rascunho", "enviado", "aprovado", "cancelado")

        for atual in estados:
            for novo in estados:
                with self.subTest(atual=atual, novo=novo):
                    motivo = (
                        "justificativa"
                        if novo in ("rascunho", "cancelado")
                        else None
                    )
                    if (atual, novo) in permitidas:
                        garantir_transicao_permitida(atual, novo, motivo)
                    else:
                        with self.assertRaises(
                            (
                                OrcamentoImutavelError,
                                TransicaoStatusInvalidaError,
                            )
                        ):
                            garantir_transicao_permitida(
                                atual, novo, motivo
                            )

    def test_transicoes_que_exigem_motivo(self):
        from app.repositories.orcamento_repository import (
            MotivoRevisaoObrigatorioError,
            garantir_transicao_permitida,
        )

        for atual, novo in (
            ("rascunho", "cancelado"),
            ("enviado", "rascunho"),
            ("enviado", "cancelado"),
        ):
            with self.subTest(atual=atual, novo=novo):
                with self.assertRaises(MotivoRevisaoObrigatorioError):
                    garantir_transicao_permitida(atual, novo, None)


if __name__ == "__main__":
    unittest.main()
