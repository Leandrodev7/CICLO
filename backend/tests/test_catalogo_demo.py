import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.catalogo_demo import (
    CATALOGO_DEMONSTRACAO,
    DATABASE_URL_ESPERADA,
    QUANTIDADE_INICIAL,
    SKU_PREFIX,
    ItemCatalogoDemo,
    chave_inventario_demo,
    dados_produto_demo,
    validar_identidade_banco,
    validar_url_banco_demo,
)


class TestCatalogoDemonstracao(unittest.TestCase):

    def test_catalogo_tem_cinquenta_skus_unicos_no_espaco_reservado(self):
        skus = [item.sku for item in CATALOGO_DEMONSTRACAO]

        self.assertEqual(len(CATALOGO_DEMONSTRACAO), 50)
        self.assertEqual(len(set(skus)), 50)
        self.assertTrue(all(sku.startswith(SKU_PREFIX) for sku in skus))
        self.assertTrue(all(len(sku) <= 40 for sku in skus))

    def test_produtos_demo_nao_inventam_barras_ou_referencias(self):
        for item in CATALOGO_DEMONSTRACAO:
            with self.subTest(sku=item.sku):
                dados = dados_produto_demo(item)
                self.assertIsNone(dados["codigo_barras"])
                self.assertIsNone(dados["categoria_id"])
                self.assertIsNone(dados["marca_id"])
                self.assertIsNone(dados["fabricante_id"])
                self.assertIn("demonstração", dados["descricao"])

    def test_carga_reserva_quantidade_e_chave_idempotente_por_sku(self):
        primeiro, segundo = CATALOGO_DEMONSTRACAO[:2]

        self.assertEqual(QUANTIDADE_INICIAL, 10)
        self.assertNotEqual(
            chave_inventario_demo(primeiro),
            chave_inventario_demo(segundo),
        )
        self.assertTrue(
            all(
                len(chave_inventario_demo(item)) <= 80
                for item in CATALOGO_DEMONSTRACAO
            )
        )

    def test_url_permitida_e_exatamente_o_banco_local_de_teste(self):
        endereco = validar_url_banco_demo(DATABASE_URL_ESPERADA)

        self.assertEqual(endereco.host, "127.0.0.1")
        self.assertEqual(endereco.port, 55432)
        self.assertEqual(endereco.database, "macchina_engine_teste")
        self.assertEqual(endereco.username, "macchina_teste")

    def test_url_de_producao_ou_porta_5432_e_rejeitada(self):
        urls_proibidas = (
            "postgresql+psycopg://macchina_teste@127.0.0.1:5432/"
            "macchina_engine_teste",
            "postgresql+psycopg://macchina_teste@127.0.0.1:55432/"
            "macchina_engine_real",
            "postgresql+psycopg://macchina_teste@localhost:55432/"
            "macchina_engine_teste",
        )
        for url in urls_proibidas:
            with self.subTest(url=url):
                with self.assertRaises(RuntimeError):
                    validar_url_banco_demo(url)

    def test_identidade_conectada_rejeita_database_role_porta_ou_host_incorretos(self):
        validar_identidade_banco(
            ("macchina_engine_teste", "macchina_teste", 55432, "127.0.0.1")
        )
        identidades_proibidas = (
            ("macchina_engine_real", "macchina_teste", 55432, "127.0.0.1"),
            ("macchina_engine_teste", "outra_role", 55432, "127.0.0.1"),
            ("macchina_engine_teste", "macchina_teste", 5432, "127.0.0.1"),
            ("macchina_engine_teste", "macchina_teste", 55432, "localhost"),
        )
        for identidade in identidades_proibidas:
            with self.subTest(identidade=identidade):
                with self.assertRaises(RuntimeError):
                    validar_identidade_banco(identidade)

    def test_item_catalogo_pode_ser_validado_sem_referencias(self):
        produto = dados_produto_demo(
            ItemCatalogoDemo("DEMO-ME26-TESTE", "Filtro de óleo")
        )

        self.assertEqual(produto["sku"], "DEMO-ME26-TESTE")
        self.assertIsNone(produto["codigo_barras"])


if __name__ == "__main__":
    unittest.main()
