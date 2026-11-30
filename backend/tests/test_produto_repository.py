import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.repositories.produto_repository import (
    ProdutoDuplicadoError,
    ProdutoReferenciaInvalidaError,
    RepositorioProdutoEmMemoria,
    classificar_integridade,
)


class TestRepositorioProdutoEmMemoria(unittest.TestCase):

    def setUp(self):
        self.repositorio = RepositorioProdutoEmMemoria()
        self.dados = {
            "nome": "Farol dianteiro",
            "sku": "FAROL-001",
            "codigo_barras": None,
            "descricao": "Farol LED",
            "categoria_id": 7,
            "marca_id": 8,
            "fabricante_id": 9,
        }

    def test_criar_atribui_id_e_persiste_valores(self):
        criado = self.repositorio.criar(self.dados)

        self.assertEqual(criado["id"], 1)
        self.assertEqual(criado["sku"], "FAROL-001")
        self.assertEqual(criado["descricao"], "Farol LED")
        self.assertEqual(criado["categoria_id"], 7)

    def test_criar_rejeita_sku_duplicado(self):
        self.repositorio.criar(self.dados)

        with self.assertRaises(ProdutoDuplicadoError) as contexto:
            self.repositorio.criar(self.dados)

        self.assertEqual(str(contexto.exception), "SKU já cadastrado.")

    def test_buscar_por_sku_inexistente_retorna_none(self):
        self.assertIsNone(self.repositorio.buscar_por_sku("FAROL-999"))

    def test_buscar_nao_devolve_referencia_interna(self):
        self.repositorio.criar(self.dados)

        encontrado = self.repositorio.buscar_por_sku("FAROL-001")
        encontrado["nome"] = "Nome alterado fora do repositorio"

        self.assertEqual(
            self.repositorio.buscar_por_sku("FAROL-001")["nome"],
            "Farol dianteiro"
        )

    def test_criar_nao_guarda_referencia_do_chamador(self):
        self.repositorio.criar(self.dados)
        self.dados["nome"] = "Nome alterado depois do cadastro"

        self.assertEqual(
            self.repositorio.buscar_por_sku("FAROL-001")["nome"],
            "Farol dianteiro"
        )


class TestClassificacaoDeIntegridade(unittest.TestCase):

    def test_unica_constraint_de_sku_gera_duplicado(self):
        erro = classificar_integridade("uq_produtos_sku", "FAROL-001")

        self.assertIsInstance(erro, ProdutoDuplicadoError)
        self.assertEqual(erro.sku, "FAROL-001")

    def test_fk_gera_referencia_invalida_com_campo(self):
        erro = classificar_integridade("fk_produtos_marca_id", "FAROL-001")

        self.assertIsInstance(erro, ProdutoReferenciaInvalidaError)
        self.assertEqual(erro.campo, "marca_id")

    def test_check_de_id_positivo_gera_referencia_invalida(self):
        erro = classificar_integridade(
            "ck_produtos_categoria_id_positivo", "FAROL-001"
        )

        self.assertIsInstance(erro, ProdutoReferenciaInvalidaError)
        self.assertEqual(erro.campo, "categoria_id")

    def test_constraint_desconhecida_nao_e_reclassificada(self):
        self.assertIsNone(classificar_integridade("outra_constraint", "FAROL-001"))


if __name__ == "__main__":
    unittest.main()
