import os
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.config import carregar_configuracao


class TestConfiguracaoBanco(unittest.TestCase):

    def test_url_completa_tem_precedencia(self):
        variaveis = {
            "DATABASE_URL": "postgresql+psycopg://usuario:senha@host.teste:5433/estoque",
            "POSTGRES_HOST": "outro.host",
            "POSTGRES_PORT": "9999",
            "POSTGRES_DB": "outro_db",
            "POSTGRES_USER": "outro_usuario",
            "POSTGRES_PASSWORD": "outra_senha",
        }

        with patch.dict(os.environ, variaveis, clear=True):
            configuracao = carregar_configuracao()

        self.assertTrue(configuracao.e_valida())
        self.assertEqual(
            configuracao.url,
            "postgresql+psycopg://usuario:senha@host.teste:5433/estoque"
        )

    def test_monta_url_com_variaveis_separadas(self):
        variaveis = {
            "POSTGRES_HOST": "localhost",
            "POSTGRES_PORT": "5432",
            "POSTGRES_DB": "macchina_engine",
            "POSTGRES_USER": "macchina",
            "POSTGRES_PASSWORD": "senha_local_de_teste",
        }

        with patch.dict(os.environ, variaveis, clear=True):
            configuracao = carregar_configuracao()

        self.assertEqual(
            configuracao.url,
            "postgresql+psycopg://macchina:senha_local_de_teste@localhost:5432/macchina_engine"
        )

    def test_sem_configuracao_url_fica_vazia(self):
        with patch.dict(os.environ, {}, clear=True):
            configuracao = carregar_configuracao()

        self.assertIsNone(configuracao.url)
        self.assertFalse(configuracao.e_valida())


if __name__ == "__main__":
    unittest.main()
