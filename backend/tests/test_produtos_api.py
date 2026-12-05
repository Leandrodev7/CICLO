import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from fastapi.testclient import TestClient
from app.api.deps import exigir_produto_criar, obter_repositorio
from app.main import app
from app.repositories.produto_repository import (
    ProdutoReferenciaInvalidaError,
    RepositorioProdutoEmMemoria,
)
from app.repositories.referencia_repository import (
    RepositorioReferenciaEmMemoria,
)


client = TestClient(app)


class TestCadastroProdutoAPI(unittest.TestCase):

    def setUp(self):
        self.repositorio = RepositorioProdutoEmMemoria()
        self.referencias = RepositorioReferenciaEmMemoria(
            produtos=self.repositorio
        )
        app.dependency_overrides[obter_repositorio] = lambda: self.repositorio
        app.dependency_overrides[exigir_produto_criar] = lambda: {
            "id": 1,
            "login": "operador",
            "permissoes": {"produto:ler", "produto:criar"},
        }

    def tearDown(self):
        app.dependency_overrides.clear()

    def assert_erro_422_padronizado(self, resposta):
        self.assertEqual(resposta.status_code, 422)
        detalhes = resposta.json()["detail"]
        self.assertIsInstance(detalhes, list)
        self.assertTrue(detalhes)
        for item in detalhes:
            self.assertEqual(set(item), {"type", "loc", "msg"})
            self.assertNotIn("input", item)

    def assert_erro_409_padronizado(self, resposta):
        self.assertEqual(resposta.status_code, 409)
        detalhes = resposta.json()["detail"]
        self.assertIsInstance(detalhes, list)
        self.assertTrue(detalhes)
        for item in detalhes:
            self.assertEqual(set(item), {"type", "loc", "msg"})
            self.assertNotIn("input", item)

    def test_produto_fica_persistido_no_repositorio(self):
        resposta = client.post(
            "/api/produtos/",
            json={
                "nome": "Farol dianteiro",
                "sku": "farol-001"
            }
        )

        self.assertEqual(resposta.status_code, 201)

        registro = self.repositorio.buscar_por_sku("FAROL-001")

        self.assertIsNotNone(registro)
        self.assertEqual(registro["id"], 1)
        self.assertEqual(registro["nome"], "Farol dianteiro")

    def test_rejeita_sku_duplicado_com_409(self):
        corpo = {
            "nome": "Farol dianteiro",
            "sku": "SENTINELA-001"
        }

        primeira = client.post("/api/produtos/", json=corpo)
        segunda = client.post("/api/produtos/", json=corpo)

        self.assertEqual(primeira.status_code, 201)
        self.assert_erro_409_padronizado(segunda)
        self.assertEqual(
            segunda.json()["detail"][0]["loc"],
            ["body", "sku"]
        )
        self.assertNotIn("SENTINELA", segunda.text)

    def test_referencia_invalida_retorna_422_padronizado(self):
        class RepositorioComReferenciaInvalida:
            def criar(self, dados, usuario_id=None):
                raise ProdutoReferenciaInvalidaError("categoria_id")

        app.dependency_overrides[obter_repositorio] = (
            lambda: RepositorioComReferenciaInvalida()
        )

        resposta = client.post(
            "/api/produtos/",
            json={
                "nome": "Farol dianteiro",
                "sku": "FAROL-001",
                "categoria_id": 999,
            }
        )

        self.assert_erro_422_padronizado(resposta)
        self.assertEqual(
            resposta.json()["detail"][0]["loc"],
            ["body", "categoria_id"]
        )
        self.assertNotIn("input", resposta.text)

    def test_referencia_inativa_retorna_422_padronizado(self):
        categoria = self.referencias.criar(
            "categorias", "Categoria", 1
        )
        self.referencias.desativar(
            "categorias", categoria["id"], "Categoria sem uso", 1
        )

        resposta = client.post(
            "/api/produtos/",
            json={
                "nome": "Farol dianteiro",
                "sku": "FAROL-001",
                "categoria_id": categoria["id"],
            }
        )

        self.assert_erro_422_padronizado(resposta)
        detalhe = resposta.json()["detail"][0]
        self.assertEqual(detalhe["loc"], ["body", "categoria_id"])
        self.assertEqual(detalhe["msg"], "Referência inativa.")

    def test_codigo_barras_duplicado_retorna_409_padronizado(self):
        primeira = client.post(
            "/api/produtos/",
            json={
                "nome": "Farol dianteiro",
                "sku": "FAROL-001",
                "codigo_barras": "789123",
            }
        )
        segunda = client.post(
            "/api/produtos/",
            json={
                "nome": "Farol traseiro",
                "sku": "FAROL-002",
                "codigo_barras": "789123",
            }
        )

        self.assertEqual(primeira.status_code, 201)
        self.assert_erro_409_padronizado(segunda)
        detalhe = segunda.json()["detail"][0]
        self.assertEqual(detalhe["loc"], ["body", "codigo_barras"])
        self.assertEqual(detalhe["msg"], "Código de barras já cadastrado.")
        self.assertNotIn("789123", segunda.text)

    def test_cadastra_produto_com_sku_valido(self):
        resposta = client.post(
            "/api/produtos/",
            json={
                "nome": "Farol dianteiro",
                "sku": "farol-001"
            }
        )

        self.assertEqual(resposta.status_code, 201)

        dados = resposta.json()

        self.assertEqual(
            dados["mensagem"],
            "Produto validado com sucesso"
        )
        self.assertEqual(
            dados["produto"]["sku"],
            "FAROL-001"
        )

    def test_rejeita_sku_com_caractere_especial(self):
        resposta = client.post(
            "/api/produtos/",
            json={
                "nome": "Farol dianteiro",
                "sku": "FAROL@001"
            }
        )

        self.assert_erro_422_padronizado(resposta)
        self.assertIn("SKU", resposta.json()["detail"][0]["msg"])

    def test_rejeita_cadastro_sem_nome(self):
        resposta = client.post(
            "/api/produtos/",
            json={
                "sku": "FAROL-001"
            }
        )

        self.assert_erro_422_padronizado(resposta)

    def test_rejeita_campos_extras(self):
        resposta = client.post(
            "/api/produtos/",
            json={
                "nome": "Farol dianteiro",
                "sku": "FAROL-001",
                "preco": 99.9,
                "campo_secreto": "SENTINELA-NAO-EXPOR"
            }
        )

        self.assert_erro_422_padronizado(resposta)
        tipos = [item["type"] for item in resposta.json()["detail"]]
        self.assertIn("extra_forbidden", tipos)
        self.assertNotIn("SENTINELA-NAO-EXPOR", resposta.text)

    def test_rejeita_id_negativo(self):
        resposta = client.post(
            "/api/produtos/",
            json={
                "nome": "Farol dianteiro",
                "sku": "FAROL-001",
                "categoria_id": -5
            }
        )

        self.assert_erro_422_padronizado(resposta)
        self.assertEqual(
            resposta.json()["detail"][0]["loc"],
            ["body", "categoria_id"]
        )

    def test_rejeita_id_zero(self):
        resposta = client.post(
            "/api/produtos/",
            json={
                "nome": "Farol dianteiro",
                "sku": "FAROL-001",
                "marca_id": 0
            }
        )

        self.assert_erro_422_padronizado(resposta)

    def test_aceita_ids_positivos(self):
        categoria = self.referencias.criar("categorias", "Categoria", 1)
        marca = self.referencias.criar("marcas", "Marca", 1)
        fabricante = self.referencias.criar("fabricantes", "Fabricante", 1)

        resposta = client.post(
            "/api/produtos/",
            json={
                "nome": "Farol dianteiro",
                "sku": "FAROL-001",
                "categoria_id": categoria["id"],
                "marca_id": marca["id"],
                "fabricante_id": fabricante["id"]
            }
        )

        self.assertEqual(resposta.status_code, 201)
        produto = resposta.json()["produto"]
        self.assertEqual(produto["categoria_id"], categoria["id"])
        self.assertEqual(produto["marca_id"], marca["id"])
        self.assertEqual(produto["fabricante_id"], fabricante["id"])

    def test_codigo_barras_vazio_e_tratado_como_ausente(self):
        resposta = client.post(
            "/api/produtos/",
            json={
                "nome": "Farol dianteiro",
                "sku": "FAROL-001",
                "codigo_barras": ""
            }
        )

        self.assertEqual(resposta.status_code, 201)
        self.assertIsNone(resposta.json()["produto"]["codigo_barras"])

    def test_codigo_barras_com_espacos_e_tratado_como_ausente(self):
        resposta = client.post(
            "/api/produtos/",
            json={
                "nome": "Farol dianteiro",
                "sku": "FAROL-001",
                "codigo_barras": "   "
            }
        )

        self.assertEqual(resposta.status_code, 201)
        self.assertIsNone(resposta.json()["produto"]["codigo_barras"])

    def test_codigo_barras_ausente_permanece_nulo(self):
        resposta = client.post(
            "/api/produtos/",
            json={
                "nome": "Farol dianteiro",
                "sku": "FAROL-001"
            }
        )

        self.assertEqual(resposta.status_code, 201)
        self.assertIsNone(resposta.json()["produto"]["codigo_barras"])

    def test_codigo_barras_valido_e_preservado(self):
        resposta = client.post(
            "/api/produtos/",
            json={
                "nome": "Farol dianteiro",
                "sku": "FAROL-001",
                "codigo_barras": "7891234567890"
            }
        )

        self.assertEqual(resposta.status_code, 201)
        self.assertEqual(
            resposta.json()["produto"]["codigo_barras"],
            "7891234567890"
        )

    def test_campos_opcionais_sao_preservados(self):
        categoria = self.referencias.criar("categorias", "Categoria", 1)
        marca = self.referencias.criar("marcas", "Marca", 1)
        fabricante = self.referencias.criar("fabricantes", "Fabricante", 1)

        resposta = client.post(
            "/api/produtos/",
            json={
                "nome": "Farol dianteiro",
                "sku": "farol-001",
                "descricao": " Farol LED ",
                "codigo_barras": "789123",
                "categoria_id": categoria["id"],
                "marca_id": marca["id"],
                "fabricante_id": fabricante["id"]
            }
        )

        self.assertEqual(resposta.status_code, 201)
        produto = resposta.json()["produto"]
        self.assertEqual(produto["sku"], "FAROL-001")
        self.assertEqual(produto["descricao"], "Farol LED")
        self.assertEqual(produto["codigo_barras"], "789123")
        self.assertEqual(produto["categoria_id"], categoria["id"])
        self.assertEqual(produto["marca_id"], marca["id"])
        self.assertEqual(produto["fabricante_id"], fabricante["id"])

    def test_erro_422_nao_expoe_valores_recebidos(self):
        resposta = client.post(
            "/api/produtos/",
            json={
                "nome": "Farol dianteiro",
                "sku": "SKU@SENTINELA",
                "descricao": "SEGREDO-NAO-EXPOR"
            }
        )

        self.assert_erro_422_padronizado(resposta)
        self.assertNotIn("SENTINELA", resposta.text)
        self.assertNotIn("SEGREDO-NAO-EXPOR", resposta.text)


class TestDependenciaRepositorio(unittest.TestCase):

    def test_dependencia_indisponivel_falha_com_mensagem_segura(self):
        with patch.dict(sys.modules, {"app.repositories.produto_sql": None}):
            with self.assertRaises(RuntimeError) as contexto:
                next(obter_repositorio())

        mensagem = str(contexto.exception).lower()
        self.assertIn("depend", mensagem)
        self.assertNotIn("traceback", mensagem)
        self.assertNotIn("postgresql", mensagem)


class TestRotasBasicas(unittest.TestCase):

    def test_rota_raiz(self):
        resposta = client.get("/")

        self.assertEqual(resposta.status_code, 200)
        self.assertEqual(
            resposta.json(),
            {"sistema": "MACCHINA ENGINE", "mensagem": "API em funcionamento"}
        )

    def test_rota_health(self):
        resposta = client.get("/api/health")

        self.assertEqual(resposta.status_code, 200)
        self.assertEqual(resposta.json(), {"status": "online"})


if __name__ == "__main__":
    unittest.main()
