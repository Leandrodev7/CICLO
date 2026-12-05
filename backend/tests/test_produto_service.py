import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.services.produto_service import normalizar_sku


class TestNormalizarSKU(unittest.TestCase):

    def test_sku_valido(self):
        self.assertEqual(normalizar_sku("farol-001"), "FAROL-001")

    def test_remove_espacos(self):
        self.assertEqual(normalizar_sku(" farol-001 "), "FAROL-001")

    def test_rejeita_sku_vazio(self):
        with self.assertRaises(ValueError):
            normalizar_sku("")

    def test_rejeita_sku_curto(self):
        with self.assertRaises(ValueError):
            normalizar_sku("AB")

    def test_rejeita_caracter_especial(self):
        with self.assertRaises(ValueError):
            normalizar_sku("FAROL@001")

    def test_rejeita_sku_longo(self):
        with self.assertRaises(ValueError):
            normalizar_sku("A" * 41)

    def test_aceita_tamanho_minimo(self):
        self.assertEqual(normalizar_sku("ABC"), "ABC")

    def test_aceita_tamanho_maximo(self):
        self.assertEqual(normalizar_sku("A" * 40), "A" * 40)

    def test_aceita_hifen(self):
        self.assertEqual(normalizar_sku("FAROL-001-LED"), "FAROL-001-LED")

    def test_aceita_numeros(self):
        self.assertEqual(normalizar_sku("123456"), "123456")

    def test_rejeita_unicode(self):
        with self.assertRaises(ValueError):
            normalizar_sku("FAROLÉ001")

    def test_rejeita_espaco_interno(self):
        with self.assertRaises(ValueError):
            normalizar_sku("FAROL 001")

    def test_rejeita_caractere_que_vira_ascii_no_upper(self):
        for valor in ("FAROLß001", "FAROLı001", "ＦＡＲＯＬ"):
            with self.subTest(valor=valor):
                with self.assertRaises(ValueError):
                    normalizar_sku(valor)


if __name__ == "__main__":
    unittest.main()
