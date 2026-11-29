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


if __name__ == "__main__":
    unittest.main()
