import os
import sys
import unittest
from configparser import ConfigParser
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

    def test_configparser_antigo_rejeita_url_com_percentual(self):
        url = (
            "postgresql+psycopg://macchina:p%40ss@localhost:5432/"
            "macchina_engine"
        )
        config = ConfigParser({"here": ""})
        config.add_section("alembic")

        with self.assertRaises(ValueError):
            config.set("alembic", "sqlalchemy.url", url)


if __name__ == "__main__":
    unittest.main()
