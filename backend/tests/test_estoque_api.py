import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from fastapi.testclient import TestClient

from app.api.deps import (
    exigir_estoque_conferir,
    exigir_estoque_ler,
    exigir_estoque_movimentar,
    obter_repositorio_estoque,
    obter_repositorio_identidade,
)
from app.main import app
from app.repositories.estoque_repository import RepositorioEstoqueEmMemoria
from app.repositories.identidade_repository import RepositorioIdentidadeEmMemoria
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


def _produto(sku, nome=None):
    return {
        "nome": nome or f"Produto {sku}",
        "sku": sku,
        "codigo_barras": None,
        "descricao": None,
        "categoria_id": None,
        "marca_id": None,
        "fabricante_id": None,
    }


class BaseEstoqueAPI(unittest.TestCase):

    def setUp(self):
        self.produtos = RepositorioProdutoEmMemoria()
        self.produto = self.produtos.criar(_produto("PECA-001"))
        self.outro_produto = self.produtos.criar(_produto("PECA-002"))
        self.produto_inativo = self.produtos.criar(_produto("PECA-003"))
        self.produtos.desativar(self.produto_inativo["id"], "teste", ADMIN["id"])
        self.repositorio = RepositorioEstoqueEmMemoria(produtos=self.produtos)
        app.dependency_overrides[obter_repositorio_estoque] = (
            lambda: self.repositorio
        )
        app.dependency_overrides[exigir_estoque_ler] = lambda: ADMIN
        app.dependency_overrides[exigir_estoque_movimentar] = lambda: ADMIN
        app.dependency_overrides[exigir_estoque_conferir] = lambda: ADMIN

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

    def movimentar(self, **alteracoes):
        dados = {
            "produto_id": self.produto["id"],
            "tipo": "entrada",
            "quantidade": 5,
            "motivo": "compra de fornecedor",
            "chave_operacao": "chave-0001",
        }
        dados.update(alteracoes)
        return client.post("/api/estoque/movimentacoes", json=dados)


class TestEstoqueAutenticacao(unittest.TestCase):

    def setUp(self):
        self.produtos = RepositorioProdutoEmMemoria()
        self.produtos.criar(_produto("PECA-001"))
        app.dependency_overrides[obter_repositorio_estoque] = (
            lambda: RepositorioEstoqueEmMemoria(produtos=self.produtos)
        )
        app.dependency_overrides[obter_repositorio_identidade] = (
            lambda: RepositorioIdentidadeEmMemoria()
        )

    def tearDown(self):
        app.dependency_overrides.clear()

    def test_sem_token_retorna_401(self):
        resposta = client.get("/api/estoque/produto/1")

        self.assertEqual(resposta.status_code, 401)
        self.assertEqual(resposta.headers["www-authenticate"], "Bearer")

    def test_operador_nao_pode_conferir_estoque(self):
        app.dependency_overrides[exigir_estoque_conferir] = lambda: OPERADOR

        resposta = client.get("/api/estoque/produto/1/conferencia")

        self.assertEqual(resposta.status_code, 403)


class TestSaldoEMovimentacoesAPI(BaseEstoqueAPI):

    def test_saldo_inicial_zero_e_produto_inexistente_404(self):
        saldo = client.get(f"/api/estoque/produto/{self.produto['id']}")
        ausente = client.get("/api/estoque/produto/999")

        self.assertEqual(saldo.status_code, 200)
        self.assertEqual(saldo.json()["saldo"], 0)
        self.assertIsNone(saldo.json()["atualizado_em"])
        self.assert_erro(ausente, 404, ["path", "produto_id"])

    def test_entrada_atualiza_saldo(self):
        primeira = self.movimentar()
        segunda = self.movimentar(
            quantidade=3, chave_operacao="chave-0002"
        )

        self.assertEqual(primeira.status_code, 201)
        self.assertEqual(primeira.json()["saldo_anterior"], 0)
        self.assertEqual(primeira.json()["saldo_posterior"], 5)
        self.assertEqual(segunda.json()["saldo_anterior"], 5)
        self.assertEqual(segunda.json()["saldo_posterior"], 8)

        saldo = client.get(f"/api/estoque/produto/{self.produto['id']}")
        self.assertEqual(saldo.json()["saldo"], 8)

    def test_entrada_que_excede_limite_do_saldo_retorna_409(self):
        no_limite = self.movimentar(
            quantidade=2_147_483_647, chave_operacao="chave-limite"
        )
        excedente = self.movimentar(
            quantidade=1, chave_operacao="chave-excedente"
        )

        self.assertEqual(no_limite.status_code, 201)
        self.assertEqual(no_limite.json()["saldo_posterior"], 2_147_483_647)
        self.assert_erro(excedente, 409, ["body", "quantidade"])
        self.assertIn(
            "excede o limite", excedente.json()["detail"][0]["msg"]
        )

        saldo = client.get(f"/api/estoque/produto/{self.produto['id']}")
        self.assertEqual(saldo.json()["saldo"], 2_147_483_647)

    def test_saida_insuficiente_retorna_409(self):
        resposta = self.movimentar(tipo="saida", quantidade=1)

        self.assert_erro(resposta, 409, ["body", "quantidade"])

    def test_saida_com_saldo_suficiente(self):
        self.movimentar(quantidade=10)
        saida = self.movimentar(
            tipo="saida", quantidade=4, chave_operacao="chave-0002"
        )

        self.assertEqual(saida.status_code, 201)
        self.assertEqual(saida.json()["saldo_posterior"], 6)

    def test_replay_idempotente_retorna_cabecalho(self):
        primeira = self.movimentar()
        segunda = self.movimentar()

        self.assertEqual(primeira.status_code, 201)
        self.assertIsNone(primeira.headers.get("Idempotent-Replay"))
        self.assertEqual(segunda.status_code, 201)
        self.assertEqual(segunda.headers["Idempotent-Replay"], "true")
        self.assertEqual(primeira.json()["id"], segunda.json()["id"])

    def test_motivo_normalizado_ainda_e_replay(self):
        self.movimentar(motivo="compra urgente")
        repetida = self.movimentar(motivo="  compra   urgente  ")

        self.assertEqual(repetida.status_code, 201)
        self.assertEqual(repetida.headers["Idempotent-Replay"], "true")

    def test_chave_reutilizada_com_dados_diferentes_retorna_409(self):
        self.movimentar()
        resposta = self.movimentar(quantidade=9)

        self.assert_erro(
            resposta, 409, ["body", "chave_operacao"]
        )

    def test_inventario_como_primeira_movimentacao(self):
        resposta = self.movimentar(
            tipo="inventario", quantidade=12, chave_operacao="inv-00001"
        )

        self.assertEqual(resposta.status_code, 201)
        self.assertEqual(resposta.json()["saldo_posterior"], 12)

    def test_inventario_apos_outra_movimentacao_retorna_409(self):
        self.movimentar()
        resposta = self.movimentar(
            tipo="inventario", quantidade=12, chave_operacao="inv-00001"
        )

        self.assert_erro(resposta, 409, ["body", "tipo"])

    def test_produto_inativo_e_inexistente(self):
        inativo = self.movimentar(
            produto_id=self.produto_inativo["id"],
            chave_operacao="chave-0002",
        )
        inexistente = self.movimentar(
            produto_id=999, chave_operacao="chave-0003"
        )

        self.assert_erro(inativo, 422, ["body", "produto_id"])
        self.assert_erro(inexistente, 404, ["body", "produto_id"])

    def test_origem_invalida_retorna_422(self):
        inexistente = self.movimentar(
            movimentacao_origem_id=999, chave_operacao="chave-0002"
        )
        outra = self.movimentar(
            produto_id=self.outro_produto["id"],
            chave_operacao="chave-0003",
        )
        cruzada = self.movimentar(
            movimentacao_origem_id=outra.json()["id"],
            chave_operacao="chave-0004",
        )

        self.assert_erro(
            inexistente, 422, ["body", "movimentacao_origem_id"]
        )
        self.assert_erro(cruzada, 422, ["body", "movimentacao_origem_id"])

    def test_ajuste_define_saldo_absoluto(self):
        self.movimentar(quantidade=10)
        ajuste = self.movimentar(
            tipo="ajuste", quantidade=7, chave_operacao="ajuste-01"
        )

        self.assertEqual(ajuste.status_code, 201)
        self.assertEqual(ajuste.json()["saldo_posterior"], 7)

    def test_listagem_filtra_por_produto_tipo_e_usuario(self):
        self.movimentar()
        self.movimentar(
            produto_id=self.outro_produto["id"],
            tipo="entrada",
            chave_operacao="chave-0002",
        )

        todos = client.get("/api/estoque/movimentacoes")
        por_produto = client.get(
            "/api/estoque/movimentacoes",
            params={"produto_id": self.outro_produto["id"]},
        )
        por_usuario = client.get(
            "/api/estoque/movimentacoes", params={"usuario_id": ADMIN["id"]}
        )
        inexistente = client.get(
            "/api/estoque/movimentacoes", params={"usuario_id": 999}
        )

        self.assertEqual(todos.json()["total"], 2)
        self.assertEqual(por_produto.json()["total"], 1)
        self.assertEqual(
            por_produto.json()["itens"][0]["produto_id"],
            self.outro_produto["id"],
        )
        self.assertEqual(por_usuario.json()["total"], 2)
        self.assertEqual(inexistente.json()["total"], 0)

    def test_resumo_estoque(self):
        self.movimentar(quantidade=5)

        resumo = client.get("/api/estoque/resumo")

        self.assertEqual(resumo.status_code, 200)
        self.assertEqual(resumo.json()["produtos_ativos"], 2)
        self.assertEqual(resumo.json()["produtos_com_saldo"], 1)
        self.assertEqual(resumo.json()["saldo_total"], 5)
        self.assertEqual(len(resumo.json()["movimentacoes_recentes"]), 1)

    def test_conferencia_consistente(self):
        self.movimentar(quantidade=5)

        conferencia = client.get(
            f"/api/estoque/produto/{self.produto['id']}/conferencia"
        )

        self.assertEqual(conferencia.status_code, 200)
        corpo = conferencia.json()
        self.assertEqual(corpo["saldo_atual"], 5)
        self.assertEqual(corpo["saldo_reconstruido"], 5)
        self.assertTrue(corpo["cadeia_consistente"])
        self.assertTrue(corpo["consistente"])
        self.assertEqual(corpo["total_movimentacoes"], 1)
        self.assertEqual(corpo["divergencias"], [])

    def test_conferencia_de_produto_inexistente_retorna_404(self):
        self.assert_erro(
            client.get("/api/estoque/produto/999/conferencia"), 404
        )

    def test_validacao_de_movimentacao(self):
        zero = self.movimentar(quantidade=0)
        excessiva = self.movimentar(quantidade=2_147_483_648)
        chave_curta = self.movimentar(chave_operacao="curta")
        motivo_curto = self.movimentar(motivo="ab")
        extra = self.movimentar(campo_extra="x")
        tipo_invalido = self.movimentar(tipo="transferencia")

        for resposta in (
            zero,
            excessiva,
            chave_curta,
            motivo_curto,
            extra,
            tipo_invalido,
        ):
            self.assert_erro(resposta, 422)


if __name__ == "__main__":
    unittest.main()
