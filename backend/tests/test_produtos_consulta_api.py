import sys
import unittest
from pathlib import Path
from urllib.parse import quote

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from fastapi.testclient import TestClient
from app.api.deps import exigir_produto_criar, exigir_produto_ler, obter_repositorio
from app.main import app
from app.repositories.produto_repository import RepositorioProdutoEmMemoria


client = TestClient(app)


class _ReferenciasAtivas:
    def buscar(self, entidade, registro_id):
        return {"id": registro_id, "ativo": True}


def _produto(
    nome,
    sku,
    codigo_barras=None,
    categoria_id=None,
    marca_id=None,
    fabricante_id=None,
):
    return {
        "nome": nome,
        "sku": sku,
        "codigo_barras": codigo_barras,
        "descricao": None,
        "categoria_id": categoria_id,
        "marca_id": marca_id,
        "fabricante_id": fabricante_id,
    }


PRODUTOS_BASE = (
    _produto("Farol dianteiro", "FAROL-001", "789001", 1, 10, 100),
    _produto("Farol traseiro", "FAROL-002", "789002", 1, 10, 100),
    _produto("Roda_100", "RODA-100", "789100", 2, 20, 200),
    _produto("Freio % especial", "FREIO-001", None, 2, 30, 200),
    _produto("Kit \\ reforçado", "KIT-001", "789005"),
    _produto("Nome duplicado", "DUP-001", "789006"),
    _produto("Nome duplicado", "DUP-002", "789007"),
)


class TestConsultaProdutosAPI(unittest.TestCase):

    def setUp(self):
        self.usar_repositorio(PRODUTOS_BASE)

    def tearDown(self):
        app.dependency_overrides.clear()

    def usar_repositorio(self, produtos):
        self.repositorio = RepositorioProdutoEmMemoria(
            referencias=_ReferenciasAtivas()
        )
        for produto in produtos:
            self.repositorio.criar(produto)
        app.dependency_overrides[obter_repositorio] = lambda: self.repositorio
        usuario = {
            "id": 1,
            "login": "operador",
            "permissoes": {"produto:ler", "produto:criar"},
        }
        app.dependency_overrides[exigir_produto_ler] = lambda: usuario
        app.dependency_overrides[exigir_produto_criar] = lambda: usuario

    def assert_erro_padronizado(self, resposta, status, loc=None):
        self.assertEqual(resposta.status_code, status)
        detalhes = resposta.json()["detail"]
        self.assertIsInstance(detalhes, list)
        self.assertTrue(detalhes)
        for item in detalhes:
            self.assertEqual(set(item), {"type", "loc", "msg"})
            self.assertNotIn("input", item)
        if loc is not None:
            self.assertEqual(detalhes[0]["loc"], loc)

    def test_listagem_vazia_retorna_200_e_total_zero(self):
        self.usar_repositorio(())

        resposta = client.get("/api/produtos/")

        self.assertEqual(resposta.status_code, 200)
        dados = resposta.json()
        self.assertEqual(dados["itens"], [])
        self.assertEqual(dados["total"], 0)
        self.assertEqual(dados["limit"], 20)
        self.assertEqual(dados["offset"], 0)

    def test_listagem_retorna_todos_em_ordem_padrao(self):
        resposta = client.get("/api/produtos/")

        self.assertEqual(resposta.status_code, 200)
        dados = resposta.json()
        self.assertEqual(dados["total"], 7)
        self.assertEqual([item["id"] for item in dados["itens"]], list(range(1, 8)))
        self.assertEqual(dados["itens"][0]["sku"], "FAROL-001")

    def test_paginacao_respeita_limit_offset_e_total(self):
        resposta = client.get("/api/produtos/?limit=2&offset=2")

        self.assertEqual(resposta.status_code, 200)
        dados = resposta.json()
        self.assertEqual([item["id"] for item in dados["itens"]], [3, 4])
        self.assertEqual(dados["total"], 7)
        self.assertEqual(dados["limit"], 2)
        self.assertEqual(dados["offset"], 2)

    def test_paginacao_nos_limites_e_offset_alem_do_total(self):
        casos = (
            ("limit=1", 1, 7),
            ("limit=100", 7, 7),
            ("offset=100", 0, 7),
        )
        for consulta, quantidade, total in casos:
            with self.subTest(consulta=consulta):
                resposta = client.get(f"/api/produtos/?{consulta}")
                self.assertEqual(resposta.status_code, 200)
                dados = resposta.json()
                self.assertEqual(len(dados["itens"]), quantidade)
                self.assertEqual(dados["total"], total)

    def test_resposta_de_consulta_nao_expoe_timestamps(self):
        respostas = (
            client.get("/api/produtos/"),
            client.get("/api/produtos/1"),
            client.get("/api/produtos/sku/FAROL-001"),
            client.get("/api/produtos/codigo-barras/789001"),
        )
        for indice, resposta in enumerate(respostas):
            with self.subTest(resposta=indice):
                self.assertEqual(resposta.status_code, 200)
                corpo = resposta.json()
                itens = corpo["itens"] if "itens" in corpo else [corpo]
                for item in itens:
                    self.assertNotIn("criado_em", item)
                    self.assertNotIn("atualizado_em", item)

    def test_parametros_de_paginacao_invalidos_retornam_422(self):
        for consulta in ("limit=0", "limit=101", "offset=-1"):
            with self.subTest(consulta=consulta):
                resposta = client.get(f"/api/produtos/?{consulta}")
                self.assert_erro_padronizado(resposta, 422)

    def test_consulta_por_id_existente_retorna_200(self):
        resposta = client.get("/api/produtos/2")

        self.assertEqual(resposta.status_code, 200)
        self.assertEqual(resposta.json()["id"], 2)
        self.assertEqual(resposta.json()["sku"], "FAROL-002")

    def test_consulta_por_id_inexistente_retorna_404(self):
        resposta = client.get("/api/produtos/999")

        self.assert_erro_padronizado(resposta, 404, ["path", "produto_id"])

    def test_id_invalido_retorna_422(self):
        for valor in (0, -1):
            with self.subTest(valor=valor):
                resposta = client.get(f"/api/produtos/{valor}")
                self.assert_erro_padronizado(resposta, 422, ["path", "produto_id"])

    def test_busca_por_sku_existente_e_normalizado(self):
        resposta = client.get("/api/produtos/sku/farol-001")

        self.assertEqual(resposta.status_code, 200)
        self.assertEqual(resposta.json()["sku"], "FAROL-001")

    def test_busca_por_sku_inexistente_retorna_404(self):
        resposta = client.get("/api/produtos/sku/FAROL-999")

        self.assert_erro_padronizado(resposta, 404, ["path", "sku"])

    def test_sku_invalido_retorna_422_sem_expor_valor(self):
        resposta = client.get("/api/produtos/sku/FAROL@001")

        self.assert_erro_padronizado(resposta, 422, ["path", "sku"])
        self.assertNotIn("FAROL@001", resposta.text)

    def test_busca_por_codigo_barras_existente_e_inexistente(self):
        encontrado = client.get("/api/produtos/codigo-barras/789001")
        ausente = client.get("/api/produtos/codigo-barras/789999")

        self.assertEqual(encontrado.status_code, 200)
        self.assertEqual(encontrado.json()["sku"], "FAROL-001")
        self.assert_erro_padronizado(
            ausente, 404, ["path", "codigo_barras"]
        )

    def test_codigo_barras_apenas_espacos_retorna_422(self):
        resposta = client.get("/api/produtos/codigo-barras/%20%20")

        self.assert_erro_padronizado(resposta, 422, ["path", "codigo_barras"])

    def test_pesquisa_por_nome_parcial_e_case_insensitive(self):
        resposta = client.get("/api/produtos/?nome=farol")

        self.assertEqual(resposta.status_code, 200)
        dados = resposta.json()
        self.assertEqual(dados["total"], 2)
        self.assertEqual(
            {item["sku"] for item in dados["itens"]},
            {"FAROL-001", "FAROL-002"},
        )

    def test_caracteres_curinga_sao_literais_na_pesquisa_por_nome(self):
        casos = (
            ("%", {"FREIO-001"}),
            ("_", {"RODA-100"}),
            ("\\", {"KIT-001"}),
        )
        for termo, esperado in casos:
            with self.subTest(termo=termo):
                resposta = client.get(f"/api/produtos/?nome={quote(termo)}")
                self.assertEqual(resposta.status_code, 200)
                self.assertEqual(
                    {item["sku"] for item in resposta.json()["itens"]},
                    esperado,
                )

    def test_filtros_individuais_e_combinados(self):
        casos = (
            ("categoria_id=1", {"FAROL-001", "FAROL-002"}),
            ("marca_id=10", {"FAROL-001", "FAROL-002"}),
            ("fabricante_id=200", {"RODA-100", "FREIO-001"}),
            (
                "categoria_id=2&marca_id=30&fabricante_id=200&nome=freio",
                {"FREIO-001"},
            ),
        )
        for consulta, esperado in casos:
            with self.subTest(consulta=consulta):
                resposta = client.get(f"/api/produtos/?{consulta}")
                self.assertEqual(resposta.status_code, 200)
                dados = resposta.json()
                self.assertEqual(dados["total"], len(esperado))
                self.assertEqual(
                    {item["sku"] for item in dados["itens"]}, esperado
                )

    def test_filtros_com_ids_invalidos_retornam_422(self):
        for consulta in ("categoria_id=0", "marca_id=-1", "fabricante_id=0"):
            with self.subTest(consulta=consulta):
                resposta = client.get(f"/api/produtos/?{consulta}")
                self.assert_erro_padronizado(resposta, 422)

    def test_ordenacao_ascendente_e_direcao_padroes(self):
        resposta = client.get("/api/produtos/?ordenar_por=nome&direcao=asc")
        self.assertEqual(resposta.status_code, 200)
        nomes = [
            item["nome"].casefold() for item in resposta.json()["itens"]
        ]
        self.assertEqual(nomes, sorted(nomes))

    def test_ordenacao_descendente_mantem_desempate_por_id(self):
        resposta = client.get("/api/produtos/?ordenar_por=nome&direcao=desc")
        self.assertEqual(resposta.status_code, 200)
        itens = resposta.json()["itens"]
        self.assertEqual([item["sku"] for item in itens[:3]], [
            "RODA-100", "DUP-001", "DUP-002"
        ])

    def test_ordenacao_por_timestamps_e_aceita(self):
        for campo in ("criado_em", "atualizado_em"):
            with self.subTest(campo=campo):
                resposta = client.get(
                    f"/api/produtos/?ordenar_por={campo}&direcao=desc"
                )
                self.assertEqual(resposta.status_code, 200)
                self.assertEqual(resposta.json()["itens"][0]["id"], 7)

    def test_ordenacao_nao_permitida_retorna_422(self):
        resposta = client.get("/api/produtos/?ordenar_por=preco")
        self.assert_erro_padronizado(resposta, 422, ["query", "ordenar_por"])

    def test_direcao_invalida_retorna_422(self):
        resposta = client.get("/api/produtos/?direcao=sideways")
        self.assert_erro_padronizado(resposta, 422, ["query", "direcao"])

    def test_erro_422_nao_expoe_valor_recebido(self):
        resposta = client.get(
            "/api/produtos/?nome=SEGREDO-NAO-EXPOR&limit=0"
        )

        self.assert_erro_padronizado(resposta, 422)
        self.assertNotIn("SEGREDO-NAO-EXPOR", resposta.text)

    def test_post_continua_com_201_e_sem_id_na_resposta(self):
        resposta = client.post(
            "/api/produtos/", json={"nome": "Farol novo", "sku": "farol-novo"}
        )

        self.assertEqual(resposta.status_code, 201)
        dados = resposta.json()
        self.assertEqual(dados["mensagem"], "Produto validado com sucesso")
        self.assertEqual(dados["produto"]["sku"], "FAROL-NOVO")
        self.assertNotIn("id", dados["produto"])

    def test_post_duplicado_continua_com_409(self):
        corpo = {"nome": "Farol novo", "sku": "FAROL-NOVO"}

        primeira = client.post("/api/produtos/", json=corpo)
        segunda = client.post("/api/produtos/", json=corpo)

        self.assertEqual(primeira.status_code, 201)
        self.assert_erro_padronizado(segunda, 409, ["body", "sku"])


if __name__ == "__main__":
    unittest.main()
