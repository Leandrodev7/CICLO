import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from fastapi.testclient import TestClient

from app.api.deps import (
    exigir_compatibilidade_confirmar,
    exigir_compatibilidade_ler,
    exigir_compatibilidade_revogar,
    exigir_veiculo_gerenciar,
    exigir_veiculo_ler,
    obter_repositorio_identidade,
    obter_repositorio_veiculo,
)
from app.main import app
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


def _produto(sku):
    return {
        "nome": f"Produto {sku}",
        "sku": sku,
        "codigo_barras": None,
        "descricao": None,
        "categoria_id": None,
        "marca_id": None,
        "fabricante_id": None,
    }


class BaseVeiculosAPI(unittest.TestCase):

    def setUp(self):
        self.produtos = RepositorioProdutoEmMemoria()
        self.produto = self.produtos.criar(_produto("PECA-001"))
        self.produto_inativo = self.produtos.criar(_produto("PECA-002"))
        self.produtos.desativar(
            self.produto_inativo["id"], "teste", ADMIN["id"]
        )
        self.repositorio = RepositorioVeiculoEmMemoria(produtos=self.produtos)
        app.dependency_overrides[obter_repositorio_veiculo] = (
            lambda: self.repositorio
        )
        app.dependency_overrides[exigir_veiculo_ler] = lambda: ADMIN
        app.dependency_overrides[exigir_veiculo_gerenciar] = lambda: ADMIN
        app.dependency_overrides[exigir_compatibilidade_ler] = lambda: ADMIN
        app.dependency_overrides[exigir_compatibilidade_confirmar] = lambda: ADMIN
        app.dependency_overrides[exigir_compatibilidade_revogar] = lambda: ADMIN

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

    def criar_veiculo(self, **alteracoes):
        dados = {
            "marca": "Volkswagen",
            "modelo": "Gol",
            "versao": "1.0",
            "ano_inicio": 2010,
            "ano_fim": 2015,
        }
        dados.update(alteracoes)
        return client.post("/api/veiculos/", json=dados)

    def confirmar(self, produto_id=None, veiculo_id=1, **alteracoes):
        dados = {"confirmado": True, "fonte": "catálogo do fabricante"}
        dados.update(alteracoes)
        return client.post(
            f"/api/compatibilidade/produtos/"
            f"{produto_id or self.produto['id']}/veiculos/{veiculo_id}",
            json=dados,
        )


class TestVeiculosAutenticacao(unittest.TestCase):

    def setUp(self):
        self.produtos = RepositorioProdutoEmMemoria()
        self.produtos.criar(_produto("PECA-001"))
        app.dependency_overrides[obter_repositorio_veiculo] = (
            lambda: RepositorioVeiculoEmMemoria(produtos=self.produtos)
        )
        app.dependency_overrides[obter_repositorio_identidade] = (
            lambda: RepositorioIdentidadeEmMemoria()
        )

    def tearDown(self):
        app.dependency_overrides.clear()

    def test_sem_token_retorna_401(self):
        resposta = client.get("/api/veiculos/")

        self.assertEqual(resposta.status_code, 401)
        self.assertEqual(resposta.headers["www-authenticate"], "Bearer")

    def test_operador_nao_gerencia_veiculos_mas_consulta(self):
        app.dependency_overrides[exigir_veiculo_ler] = lambda: OPERADOR
        app.dependency_overrides[exigir_veiculo_gerenciar] = lambda: OPERADOR

        listagem = client.get("/api/veiculos/")
        criacao = client.post(
            "/api/veiculos/",
            json={
                "marca": "Fiat",
                "modelo": "Uno",
                "ano_inicio": 2010,
                "ano_fim": 2015,
            },
        )

        self.assertEqual(listagem.status_code, 200)
        self.assertEqual(criacao.status_code, 403)

    def test_operador_nao_pode_revogar_compatibilidade(self):
        app.dependency_overrides[exigir_compatibilidade_revogar] = (
            lambda: OPERADOR
        )

        resposta = client.post(
            "/api/compatibilidade/1/desativar", json={"motivo": "teste"}
        )

        self.assertEqual(resposta.status_code, 403)


class TestCrudVeiculosAPI(BaseVeiculosAPI):

    def test_criar_buscar_e_listar(self):
        criacao = self.criar_veiculo()
        outro = self.criar_veiculo(modelo="Saveiro", versao=None)

        self.assertEqual(criacao.status_code, 201)
        self.assertEqual(criacao.json()["id"], 1)
        self.assertTrue(criacao.json()["ativo"])
        self.assertEqual(outro.status_code, 201)

        busca = client.get("/api/veiculos/1")
        self.assertEqual(busca.status_code, 200)
        self.assertEqual(busca.json()["modelo"], "Gol")

        listagem = client.get("/api/veiculos/")
        self.assertEqual(listagem.json()["total"], 2)

        por_marca = client.get("/api/veiculos/", params={"marca": "volks"})
        por_modelo = client.get("/api/veiculos/", params={"modelo": "save"})
        self.assertEqual(por_marca.json()["total"], 2)
        self.assertEqual(por_modelo.json()["total"], 1)

    def test_veiculo_duplicado_retorna_409(self):
        self.criar_veiculo()
        resposta = self.criar_veiculo(marca="volkswagen", versao="1.0")

        self.assert_erro(resposta, 409, ["body"])

    def test_atualizar_e_bloquear_duplicidade(self):
        self.criar_veiculo()
        self.criar_veiculo(modelo="Saveiro", versao=None)

        atualizacao = client.put(
            "/api/veiculos/1",
            json={
                "marca": "Volkswagen",
                "modelo": "Gol G5",
                "versao": "1.6",
                "ano_inicio": 2012,
                "ano_fim": 2018,
            },
        )
        self.assertEqual(atualizacao.status_code, 200)
        self.assertEqual(atualizacao.json()["modelo"], "Gol G5")

        duplicado = client.put(
            "/api/veiculos/1",
            json={
                "marca": "Volkswagen",
                "modelo": "Saveiro",
                "versao": None,
                "ano_inicio": 2010,
                "ano_fim": 2015,
            },
        )
        self.assert_erro(duplicado, 409, ["body"])

    def test_ano_final_menor_que_inicial_retorna_422(self):
        resposta = self.criar_veiculo(ano_inicio=2015, ano_fim=2010)

        self.assert_erro(resposta, 422)

    def test_desativar_reativar_e_filtrar_inativos(self):
        self.criar_veiculo()

        desativacao = client.request(
            "DELETE", "/api/veiculos/1", json={"motivo": "fora de linha"}
        )
        self.assertEqual(desativacao.status_code, 204)

        self.assertFalse(client.get("/api/veiculos/1").json()["ativo"])
        self.assertEqual(client.get("/api/veiculos/").json()["total"], 0)
        self.assertEqual(
            client.get(
                "/api/veiculos/", params={"incluir_inativos": True}
            ).json()["total"],
            1,
        )

        repetida = client.request(
            "DELETE", "/api/veiculos/1", json={"motivo": "outro motivo"}
        )
        self.assert_erro(repetida, 409, ["path", "veiculo_id"])

        reativacao = client.post("/api/veiculos/1/reativar")
        self.assertEqual(reativacao.status_code, 200)
        self.assertTrue(reativacao.json()["ativo"])

        ja_ativo = client.post("/api/veiculos/1/reativar")
        self.assert_erro(ja_ativo, 409, ["path", "veiculo_id"])

    def test_historico_do_veiculo(self):
        self.criar_veiculo()
        client.put(
            "/api/veiculos/1",
            json={
                "marca": "Volkswagen",
                "modelo": "Gol G5",
                "versao": "1.6",
                "ano_inicio": 2012,
                "ano_fim": 2018,
            },
        )
        client.request(
            "DELETE", "/api/veiculos/1", json={"motivo": "fora de linha"}
        )
        client.post("/api/veiculos/1/reativar")

        historico = client.get("/api/veiculos/1/historico")

        self.assertEqual(historico.status_code, 200)
        self.assertEqual(
            [evento["acao"] for evento in historico.json()],
            ["criado", "atualizado", "desativado", "reativado"],
        )

    def test_veiculo_inexistente_retorna_404(self):
        self.assert_erro(client.get("/api/veiculos/99"), 404)
        self.assert_erro(
            client.put(
                "/api/veiculos/99",
                json={
                    "marca": "Fiat",
                    "modelo": "Uno",
                    "ano_inicio": 2010,
                    "ano_fim": 2015,
                },
            ),
            404,
        )
        self.assert_erro(
            client.request(
                "DELETE", "/api/veiculos/99", json={"motivo": "teste"}
            ),
            404,
        )
        self.assert_erro(client.post("/api/veiculos/99/reativar"), 404)
        self.assert_erro(client.get("/api/veiculos/99/historico"), 404)


class TestCompatibilidadeAPI(BaseVeiculosAPI):

    def test_confirmacao_exige_confirmado_verdadeiro(self):
        self.criar_veiculo()

        sem_campo = client.post(
            f"/api/compatibilidade/produtos/{self.produto['id']}/veiculos/1",
            json={"fonte": "catálogo"},
        )
        falso = self.confirmar(confirmado=False)

        self.assert_erro(sem_campo, 422)
        self.assert_erro(falso, 422)

    def test_confirmar_listar_e_revogar_compatibilidade(self):
        self.criar_veiculo()

        criacao = self.confirmar()
        self.assertEqual(criacao.status_code, 201)
        self.assertEqual(criacao.json()["produto_id"], self.produto["id"])
        self.assertEqual(
            criacao.json()["confirmado_por_usuario_id"], ADMIN["id"]
        )
        self.assertTrue(criacao.json()["ativo"])

        listagem = client.get(
            f"/api/compatibilidade/produtos/{self.produto['id']}"
        )
        self.assertEqual(listagem.status_code, 200)
        self.assertEqual(len(listagem.json()["itens"]), 1)

        revogacao = client.post(
            "/api/compatibilidade/1/desativar",
            json={"motivo": "informação incorreta"},
        )
        self.assertEqual(revogacao.status_code, 200)
        self.assertFalse(revogacao.json()["ativo"])

        apos_revogar = client.get(
            f"/api/compatibilidade/produtos/{self.produto['id']}"
        )
        self.assertEqual(apos_revogar.json()["itens"], [])

        repetida = client.post(
            "/api/compatibilidade/1/desativar",
            json={"motivo": "outro motivo"},
        )
        self.assert_erro(repetida, 409, ["path", "compatibilidade_id"])

    def test_duplicidade_apenas_entre_vinculos_ativos(self):
        self.criar_veiculo()
        self.confirmar()

        duplicada = self.confirmar()
        self.assert_erro(duplicada, 409)

        client.post(
            "/api/compatibilidade/1/desativar",
            json={"motivo": "revisão"},
        )
        nova = self.confirmar()
        self.assertEqual(nova.status_code, 201)
        self.assertEqual(nova.json()["id"], 2)

    def test_produto_ou_veiculo_invalido(self):
        self.criar_veiculo()
        veiculo_inativo = self.criar_veiculo(
            modelo="Saveiro", versao=None
        ).json()
        client.request(
            "DELETE",
            f"/api/veiculos/{veiculo_inativo['id']}",
            json={"motivo": "fora de linha"},
        )

        produto_inexistente = self.confirmar(produto_id=999)
        produto_inativo = self.confirmar(
            produto_id=self.produto_inativo["id"]
        )
        veiculo_inexistente = self.confirmar(veiculo_id=999)
        veiculo_inativo_resposta = self.confirmar(veiculo_id=veiculo_inativo["id"])

        self.assert_erro(produto_inexistente, 404, ["path", "produto_id"])
        self.assert_erro(produto_inativo, 422, ["path", "produto_id"])
        self.assert_erro(veiculo_inexistente, 404, ["path", "veiculo_id"])
        self.assert_erro(
            veiculo_inativo_resposta, 422, ["path", "veiculo_id"]
        )

    def test_listar_produto_inexistente_404_e_inativo_vazio(self):
        self.assert_erro(
            client.get("/api/compatibilidade/produtos/999"),
            404,
            ["path", "produto_id"],
        )
        resposta = client.get(
            f"/api/compatibilidade/produtos/{self.produto_inativo['id']}"
        )
        self.assertEqual(resposta.status_code, 200)
        self.assertEqual(resposta.json()["itens"], [])

    def test_desativar_veiculo_desativa_compatibilidades(self):
        self.criar_veiculo()
        self.confirmar()

        client.request(
            "DELETE", "/api/veiculos/1", json={"motivo": "fora de linha"}
        )

        listagem = client.get(
            f"/api/compatibilidade/produtos/{self.produto['id']}"
        )
        self.assertEqual(listagem.json()["itens"], [])

    def test_historico_da_compatibilidade(self):
        self.criar_veiculo()
        self.confirmar()
        client.post(
            "/api/compatibilidade/1/desativar",
            json={"motivo": "informação incorreta"},
        )

        historico = client.get("/api/compatibilidade/1/historico")

        self.assertEqual(historico.status_code, 200)
        self.assertEqual(
            [evento["acao"] for evento in historico.json()],
            ["confirmada", "desativada"],
        )

    def test_compatibilidade_inexistente_retorna_404(self):
        self.assert_erro(
            client.post(
                "/api/compatibilidade/99/desativar",
                json={"motivo": "teste"},
            ),
            404,
            ["path", "compatibilidade_id"],
        )
        self.assert_erro(
            client.get("/api/compatibilidade/99/historico"), 404
        )


if __name__ == "__main__":
    unittest.main()
