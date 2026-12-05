import os
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.config import url_para_migracao


class TestUrlParaMigracao(unittest.TestCase):

    def test_url_com_senha_especial_chega_intacta(self):
        url = (
            "postgresql+psycopg://macchina:p%40ss%23local@localhost:5432/"
            "macchina_engine"
        )

        with patch.dict(os.environ, {"DATABASE_URL": url}, clear=True):
            resultado = url_para_migracao()

        self.assertEqual(resultado, url)

    def test_sem_configuracao_falha_sem_revelar_credenciais(self):
        with patch.dict(os.environ, {}, clear=True):
            with self.assertRaises(RuntimeError) as contexto:
                url_para_migracao()

        mensagem = str(contexto.exception).lower()
        self.assertNotIn("postgresql", mensagem)
        self.assertNotIn("senha", mensagem)
        self.assertNotIn("password", mensagem)

    def test_url_montada_preserva_senha_com_caracter_especial(self):
        variaveis = {
            "POSTGRES_HOST": "localhost",
            "POSTGRES_PORT": "5432",
            "POSTGRES_DB": "macchina_engine",
            "POSTGRES_USER": "macchina",
            "POSTGRES_PASSWORD": "p@ss#local",
        }

        with patch.dict(os.environ, variaveis, clear=True):
            resultado = url_para_migracao()

        self.assertEqual(
            resultado,
            "postgresql+psycopg://macchina:p%40ss%23local@localhost:5432/"
            "macchina_engine",
        )


if __name__ == "__main__":
    unittest.main()
