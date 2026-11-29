
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from fastapi.testclient import TestClient
from app.main import app


client = TestClient(app)


class TestCadastroProdutoAPI(unittest.TestCase):

    def test_cadastra_produto_com_sku_valido(self):
        resposta = client.post(
            "/api/produtos/",
            json={
                "nome": "Farol dianteiro",
                "sku": "farol-001"
            }
        )

        self.assertEqual(resposta.status_code, 200)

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

        self.assertEqual(resposta.status_code, 422)

    def test_rejeita_cadastro_sem_nome(self):
        resposta = client.post(
            "/api/produtos/",
            json={
                "sku": "FAROL-001"
            }
        )

        self.assertEqual(resposta.status_code, 422)


if __name__ == "__main__":
    unittest.main()
