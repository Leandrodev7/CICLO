import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from fastapi.testclient import TestClient

from app.api.deps import (
    exigir_referencia_gerenciar,
    exigir_referencia_ler,
    obter_repositorio_identidade,
    obter_repositorio_referencia,
)
from app.main import app
from app.repositories.identidade_repository import RepositorioIdentidadeEmMemoria
from app.repositories.produto_repository import RepositorioProdutoEmMemoria
from app.repositories.referencia_repository import RepositorioReferenciaEmMemoria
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


def _produto(sku, **referencias):
    return {
        "nome": f"Produto {sku}",
        "sku": sku,
        "codigo_barras": None,
        "descricao": None,
        "categoria_id": None,
        "marca_id": None,
        "fabricante_id": None,
        **referencias,
    }


class BaseReferenciasAPI(unittest.TestCase):

    def setUp(self):
        self.produtos = RepositorioProdutoEmMemoria()
        self.repositorio = RepositorioReferenciaEmMemoria(produtos=self.produtos)
        app.dependency_overrides[obter_repositorio_referencia] = (
            lambda: self.repositorio
        )
        app.dependency_overrides[exigir_referencia_ler] = lambda: ADMIN
        app.dependency_overrides[exigir_referencia_gerenciar] = lambda: ADMIN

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


class TestReferenciasAutenticacao(unittest.TestCase):

    def setUp(self):
        self.repositorio = RepositorioReferenciaEmMemoria()
        app.dependency_overrides[obter_repositorio_referencia] = (
            lambda: self.repositorio
        )
        app.dependency_overrides[obter_repositorio_identidade] = (
            lambda: RepositorioIdentidadeEmMemoria()
        )

    def tearDown(self):
        app.dependency_overrides.clear()

    def test_sem_token_retorna_401(self):
        resposta = client.get("/api/categorias")

        self.assertEqual(resposta.status_code, 401)
        self.assertEqual(resposta.headers["www-authenticate"], "Bearer")

    def test_operador_sem_permissao_de_gerenciar_retorna_403(self):
        app.dependency_overrides[exigir_referencia_ler] = lambda: OPERADOR
        app.dependency_overrides[exigir_referencia_gerenciar] = lambda: OPERADOR

        criacao = client.post("/api/categorias", json={"nome": "Freios"})
        listagem = client.get("/api/categorias")

        self.assertEqual(criacao.status_code, 403)
        self.assertEqual(listagem.status_code, 200)


class TestCrudReferenciasAPI(BaseReferenciasAPI):

    def test_criar_listar_e_buscar(self):
        criacao = client.post(
            "/api/categorias", json={"nome": "Iluminação"}
        )

        self.assertEqual(criacao.status_code, 201)
        corpo = criacao.json()
        self.assertEqual(corpo["id"], 1)
        self.assertEqual(corpo["nome"], "Iluminação")
        self.assertTrue(corpo["ativo"])

        busca = client.get("/api/categorias/1")
        self.assertEqual(busca.status_code, 200)
        self.assertEqual(busca.json()["nome"], "Iluminação")

        listagem = client.get("/api/categorias")
        self.assertEqual(listagem.status_code, 200)
        self.assertEqual(listagem.json()["total"], 1)
        self.assertEqual(len(listagem.json()["itens"]), 1)

        filtrada = client.get("/api/categorias", params={"nome": "ilum"})
        self.assertEqual(filtrada.json()["total"], 1)

        vazia = client.get("/api/categorias", params={"nome": "inexistente"})
        self.assertEqual(vazia.json()["total"], 0)

    def test_busca_trata_curingas_como_literal(self):
        client.post("/api/categorias", json={"nome": "Freios ABS"})
        client.post("/api/categorias", json={"nome": "Suspensão"})

        porcentagem = client.get("/api/categorias", params={"nome": "%"})
        sublinhado = client.get("/api/categorias", params={"nome": "_"})

        self.assertEqual(porcentagem.json()["total"], 0)
        self.assertEqual(sublinhado.json()["total"], 0)

    def test_nome_duplicado_retorna_409(self):
        client.post("/api/categorias", json={"nome": "Freios"})
        resposta = client.post("/api/categorias", json={"nome": "Freios"})

        self.assert_erro(resposta, 409, ["body", "nome"])

    def test_atualizar_e_bloquear_nome_duplicado(self):
        client.post("/api/categorias", json={"nome": "Freios"})
        client.post("/api/categorias", json={"nome": "Suspensão"})

        atualizacao = client.put(
            "/api/categorias/1", json={"nome": "Sistema de freios"}
        )
        self.assertEqual(atualizacao.status_code, 200)
        self.assertEqual(atualizacao.json()["nome"], "Sistema de freios")

        duplicada = client.put(
            "/api/categorias/1", json={"nome": "Suspensão"}
        )
        self.assert_erro(duplicada, 409, ["body", "nome"])

    def test_buscar_atualizar_e_remover_inexistente_retorna_404(self):
        self.assert_erro(
            client.get("/api/categorias/99"), 404, ["path", "registro_id"]
        )
        self.assert_erro(
            client.put("/api/categorias/99", json={"nome": "Nova"}),
            404,
            ["path", "registro_id"],
        )
        self.assert_erro(
            client.request(
                "DELETE", "/api/categorias/99", json={"motivo": "inexistente"}
            ),
            404,
            ["path", "registro_id"],
        )

    def test_desativar_reativar_e_filtrar_inativos(self):
        client.post("/api/categorias", json={"nome": "Freios"})

        desativacao = client.request(
            "DELETE", "/api/categorias/1", json={"motivo": "linha descontinuada"}
        )
        self.assertEqual(desativacao.status_code, 204)

        busca = client.get("/api/categorias/1")
        self.assertEqual(busca.status_code, 200)
        self.assertFalse(busca.json()["ativo"])

        ativos = client.get("/api/categorias")
        self.assertEqual(ativos.json()["total"], 0)

        todos = client.get("/api/categorias", params={"incluir_inativos": True})
        self.assertEqual(todos.json()["total"], 1)

        repetida = client.request(
            "DELETE", "/api/categorias/1", json={"motivo": "outro motivo"}
        )
        self.assert_erro(repetida, 409, ["path", "registro_id"])

        reativacao = client.post("/api/categorias/1/reativar")
        self.assertEqual(reativacao.status_code, 200)
        self.assertTrue(reativacao.json()["ativo"])

        ja_ativa = client.post("/api/categorias/1/reativar")
        self.assert_erro(ja_ativa, 409, ["path", "registro_id"])

    def test_historico_registra_acoes(self):
        client.post("/api/categorias", json={"nome": "Freios"})
        client.put("/api/categorias/1", json={"nome": "Freios novos"})
        client.request(
            "DELETE", "/api/categorias/1", json={"motivo": "sem uso"}
        )
        client.post("/api/categorias/1/reativar")

        historico = client.get("/api/categorias/1/historico")

        self.assertEqual(historico.status_code, 200)
        acoes = [evento["acao"] for evento in historico.json()]
        self.assertEqual(
            acoes, ["criado", "atualizado", "desativado", "reativado"]
        )
        self.assertTrue(
            all(evento["usuario_id"] == ADMIN["id"] for evento in historico.json())
        )

    def test_historico_de_registro_inexistente_retorna_404(self):
        self.assert_erro(
            client.get("/api/categorias/99/historico"), 404
        )

    def test_validacao_de_nome_e_campos_extras(self):
        nome_curto = client.post("/api/categorias", json={"nome": "A"})
        self.assert_erro(nome_curto, 422)

        extra = client.post(
            "/api/categorias", json={"nome": "Freios", "ativo": False}
        )
        self.assert_erro(extra, 422)

    def test_entidade_invalida_retorna_422(self):
        self.assert_erro(client.get("/api/inexistentes"), 422)
        self.assert_erro(
            client.post("/api/inexistentes", json={"nome": "Teste"}), 422
        )

    def test_desativacao_exige_motivo_valido(self):
        client.post("/api/categorias", json={"nome": "Freios"})

        sem_motivo = client.request("DELETE", "/api/categorias/1", json={})
        curto = client.request(
            "DELETE", "/api/categorias/1", json={"motivo": "ab"}
        )

        self.assert_erro(sem_motivo, 422)
        self.assert_erro(curto, 422)


class TestDesativacaoReferenciaComProdutos(BaseReferenciasAPI):

    def test_categoria_com_produto_ativo_nao_pode_ser_desativada(self):
        client.post("/api/categorias", json={"nome": "Freios"})
        self.produtos.criar(_produto("FREIO-001", categoria_id=1))

        resposta = client.request(
            "DELETE", "/api/categorias/1", json={"motivo": "limpeza"}
        )

        self.assert_erro(resposta, 409, ["path", "registro_id"])

    def test_categoria_com_apenas_produto_inativo_pode_ser_desativada(self):
        client.post("/api/categorias", json={"nome": "Freios"})
        produto = self.produtos.criar(_produto("FREIO-001", categoria_id=1))
        self.produtos.desativar(produto["id"], "teste", ADMIN["id"])

        resposta = client.request(
            "DELETE", "/api/categorias/1", json={"motivo": "limpeza"}
        )

        self.assertEqual(resposta.status_code, 204)

    def test_marca_e_fabricante_tambem_sao_protegidos(self):
        marca = client.post("/api/marcas", json={"nome": "Bosch"}).json()
        fabricante = client.post(
            "/api/fabricantes", json={"nome": "Bosch"}
        ).json()
        self.produtos.criar(
            _produto(
                "PEÇA-001",
                marca_id=marca["id"],
                fabricante_id=fabricante["id"],
            )
        )

        resposta_marca = client.request(
            "DELETE", f"/api/marcas/{marca['id']}", json={"motivo": "limpeza"}
        )
        resposta_fabricante = client.request(
            "DELETE",
            f"/api/fabricantes/{fabricante['id']}",
            json={"motivo": "limpeza"},
        )

        self.assert_erro(resposta_marca, 409, ["path", "registro_id"])
        self.assert_erro(resposta_fabricante, 409, ["path", "registro_id"])

    def test_fornecedor_pode_ser_desativado_sem_checagem_de_produtos(self):
        client.post("/api/fornecedores", json={"nome": "Distribuidora Sul"})
        self.produtos.criar(_produto("PEÇA-001"))

        resposta = client.request(
            "DELETE", "/api/fornecedores/1", json={"motivo": "fim de contrato"}
        )

        self.assertEqual(resposta.status_code, 204)


if __name__ == "__main__":
    unittest.main()
