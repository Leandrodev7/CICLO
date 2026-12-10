import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from fastapi.testclient import TestClient

from app.api.deps import (
    exigir_produto_atualizar,
    exigir_produto_criar,
    exigir_produto_excluir,
    exigir_produto_ler,
    obter_repositorio,
    obter_repositorio_estoque,
    obter_repositorio_identidade,
    obter_repositorio_veiculo,
)
from app.main import app
from app.repositories.estoque_repository import RepositorioEstoqueEmMemoria
from app.repositories.identidade_repository import RepositorioIdentidadeEmMemoria
from app.repositories.produto_repository import RepositorioProdutoEmMemoria
from app.repositories.veiculo_repository import RepositorioVeiculoEmMemoria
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


def _dados_produto(sku, **alteracoes):
    dados = {
        "nome": f"Produto {sku}",
        "sku": sku,
        "codigo_barras": None,
        "descricao": "Peça de reposição",
        "categoria_id": None,
        "marca_id": None,
        "fabricante_id": None,
        **alteracoes,
    }
    return dados


class BaseProdutosOperacoes(unittest.TestCase):

    def setUp(self):
        self.produtos = RepositorioProdutoEmMemoria()
        self.estoque = RepositorioEstoqueEmMemoria(produtos=self.produtos)
        self.veiculos = RepositorioVeiculoEmMemoria(produtos=self.produtos)
        self.produto = self.produtos.criar(
            _dados_produto("PECA-001"), usuario_id=ADMIN["id"]
        )
        app.dependency_overrides[obter_repositorio] = lambda: self.produtos
        app.dependency_overrides[obter_repositorio_estoque] = (
            lambda: self.estoque
        )
        app.dependency_overrides[obter_repositorio_veiculo] = (
            lambda: self.veiculos
        )
        app.dependency_overrides[exigir_produto_ler] = lambda: ADMIN
        app.dependency_overrides[exigir_produto_criar] = lambda: ADMIN
        app.dependency_overrides[exigir_produto_atualizar] = lambda: ADMIN
        app.dependency_overrides[exigir_produto_excluir] = lambda: ADMIN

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

    def atualizar(self, produto_id=None, **alteracoes):
        dados = _dados_produto("PECA-001")
        dados.update(alteracoes)
        return client.put(
            f"/api/produtos/{produto_id or self.produto['id']}", json=dados
        )


class TestProdutosAutenticacao(unittest.TestCase):

    def setUp(self):
        self.produtos = RepositorioProdutoEmMemoria()
        self.produtos.criar(_dados_produto("PECA-001"))
        app.dependency_overrides[obter_repositorio] = lambda: self.produtos
        app.dependency_overrides[obter_repositorio_estoque] = (
            lambda: RepositorioEstoqueEmMemoria(produtos=self.produtos)
        )
        app.dependency_overrides[obter_repositorio_veiculo] = (
            lambda: RepositorioVeiculoEmMemoria(produtos=self.produtos)
        )
        app.dependency_overrides[obter_repositorio_identidade] = (
            lambda: RepositorioIdentidadeEmMemoria()
        )

    def tearDown(self):
        app.dependency_overrides.clear()

    def test_sem_token_retorna_401(self):
        resposta = client.put(
            "/api/produtos/1", json=_dados_produto("PECA-001")
        )

        self.assertEqual(resposta.status_code, 401)
        self.assertEqual(resposta.headers["www-authenticate"], "Bearer")

    def test_operador_atualiza_mas_nao_exclui(self):
        app.dependency_overrides[exigir_produto_atualizar] = lambda: OPERADOR
        app.dependency_overrides[exigir_produto_excluir] = lambda: OPERADOR

        atualizacao = client.put(
            "/api/produtos/1",
            json=_dados_produto("PECA-001", nome="Produto revisado"),
        )
        exclusao = client.request(
            "DELETE", "/api/produtos/1", json={"motivo": "teste"}
        )

        self.assertEqual(atualizacao.status_code, 200)
        self.assertEqual(exclusao.status_code, 403)


class TestEdicaoProdutosAPI(BaseProdutosOperacoes):

    def test_atualizar_produto(self):
        resposta = self.atualizar(
            nome="Farol revisado",
            sku="farol-001",
            descricao="Farol dianteiro",
        )

        self.assertEqual(resposta.status_code, 200)
        corpo = resposta.json()
        self.assertEqual(corpo["sku"], "FAROL-001")
        self.assertEqual(corpo["nome"], "Farol revisado")
        self.assertTrue(corpo["ativo"])

        persistido = self.produtos.buscar_por_id(self.produto["id"])
        self.assertEqual(persistido["sku"], "FAROL-001")

    def test_sku_invalido_retorna_422(self):
        resposta = self.atualizar(sku="SKU COM ESPAÇO")

        self.assert_erro(resposta, 422, ["body", "sku"])

    def test_atualizar_com_sku_duplicado_retorna_409(self):
        self.produtos.criar(_dados_produto("PECA-002"))

        resposta = self.atualizar(sku="PECA-002")

        self.assert_erro(resposta, 409, ["body", "sku"])

    def test_atualizar_inexistente_retorna_404(self):
        resposta = self.atualizar(produto_id=999)

        self.assert_erro(resposta, 404, ["path", "produto_id"])

    def test_campos_extras_sao_rejeitados(self):
        dados = _dados_produto("PECA-001")
        dados["ativo"] = False

        resposta = client.put("/api/produtos/1", json=dados)

        self.assert_erro(resposta, 422)


class TestExclusaoLogicaProdutosAPI(BaseProdutosOperacoes):

    def test_desativar_e_reativar_produto(self):
        desativacao = client.request(
            "DELETE", "/api/produtos/1", json={"motivo": "linha encerrada"}
        )
        self.assertEqual(desativacao.status_code, 204)

        self.assertFalse(self.produtos.buscar_por_id(1)["ativo"])
        self.assert_erro(client.get("/api/produtos/1"), 404)
        inativo = client.get(
            "/api/produtos/1", params={"incluir_inativos": True}
        )
        self.assertEqual(inativo.status_code, 200)
        self.assertFalse(inativo.json()["ativo"])
        self.assertEqual(client.get("/api/produtos/").json()["total"], 0)
        self.assertEqual(
            client.get(
                "/api/produtos/", params={"incluir_inativos": True}
            ).json()["total"],
            1,
        )

        reativacao = client.post("/api/produtos/1/reativar")
        self.assertEqual(reativacao.status_code, 200)
        self.assertTrue(reativacao.json()["ativo"])
        self.assertEqual(client.get("/api/produtos/1").status_code, 200)

    def test_ja_inativo_nao_pode_ser_desativado_novamente(self):
        client.request(
            "DELETE", "/api/produtos/1", json={"motivo": "linha encerrada"}
        )
        resposta = client.request(
            "DELETE", "/api/produtos/1", json={"motivo": "outro motivo"}
        )

        self.assert_erro(resposta, 409, ["path", "produto_id"])

    def test_produto_ativo_nao_pode_ser_reativado(self):
        resposta = client.post("/api/produtos/1/reativar")

        self.assert_erro(resposta, 409, ["path", "produto_id"])

    def test_produto_com_saldo_nao_pode_ser_desativado(self):
        self.estoque.registrar_movimentacao({
            "produto_id": 1,
            "tipo": "entrada",
            "quantidade": 3,
            "motivo": "compra",
            "chave_operacao": "chave-0001",
            "usuario_id": ADMIN["id"],
        })

        resposta = client.request(
            "DELETE", "/api/produtos/1", json={"motivo": "linha encerrada"}
        )

        self.assert_erro(resposta, 409, ["path", "produto_id"])
        self.assertTrue(self.produtos.buscar_por_id(1)["ativo"])

    def test_desativacao_cascateia_compatibilidades(self):
        veiculo = self.veiculos.criar_veiculo(
            {
                "marca": "Volkswagen",
                "modelo": "Gol",
                "versao": "1.0",
                "ano_inicio": 2010,
                "ano_fim": 2015,
            },
            ADMIN["id"],
        )
        compatibilidade = self.veiculos.confirmar_compatibilidade(
            1,
            veiculo["id"],
            {"confirmado": True, "fonte": "catálogo"},
            ADMIN["id"],
        )

        resposta = client.request(
            "DELETE", "/api/produtos/1", json={"motivo": "linha encerrada"}
        )

        self.assertEqual(resposta.status_code, 204)
        self.assertFalse(
            self.veiculos.buscar_compatibilidade(compatibilidade["id"])["ativo"]
        )
        self.assertEqual(
            self.veiculos.listar_compatibilidades_produto(1), []
        )

    def test_exclusao_inexistente_retorna_404(self):
        resposta = client.request(
            "DELETE", "/api/produtos/99", json={"motivo": "teste"}
        )

        self.assert_erro(resposta, 404, ["path", "produto_id"])

    def test_exclusao_exige_motivo_valido(self):
        sem_motivo = client.request("DELETE", "/api/produtos/1", json={})
        curto = client.request(
            "DELETE", "/api/produtos/1", json={"motivo": "ab"}
        )

        self.assert_erro(sem_motivo, 422)
        self.assert_erro(curto, 422)

    def test_historico_registra_ciclo_de_vida(self):
        self.atualizar(nome="Produto revisado")
        client.request(
            "DELETE", "/api/produtos/1", json={"motivo": "linha encerrada"}
        )
        client.post("/api/produtos/1/reativar")

        historico = client.get("/api/produtos/1/historico")

        self.assertEqual(historico.status_code, 200)
        self.assertEqual(
            [evento["acao"] for evento in historico.json()],
            ["criado", "atualizado", "desativado", "reativado"],
        )

    def test_historico_de_inexistente_retorna_404(self):
        self.assert_erro(client.get("/api/produtos/99/historico"), 404)


if __name__ == "__main__":
    unittest.main()
